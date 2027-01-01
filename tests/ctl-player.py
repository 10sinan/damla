#!/usr/bin/env python3
"""A fake MPRIS player that does only what the test tells it (private session bus only).

  ctl-player.py <name> <art-dir> <log> [json state]

Owns org.mpris.MediaPlayer2.<name>. tests/music-players-body.sh starts several of them and
changes their state with `test.Ctl.Set '<json>'`; only the properties named there are
announced. {"dropfor": ms, ...} leaves the bus for that long and returns with the new state.
{"oneby": ms, ...} announces one property after another, in the order given, as Chrome does.
Every MPRIS method that is called is written to <log>. (fake-player.py plays by itself.)
"""
import json
import sys

import gi

gi.require_version("Gio", "2.0")
from gi.repository import Gio, GLib  # noqa: E402

NAME, ART_DIR, LOG = sys.argv[1:4]
BUS = "org.mpris.MediaPlayer2." + NAME
PATH = "/org/mpris/MediaPlayer2"
IFACE = "org.mpris.MediaPlayer2.Player"
XML = """
<node>
  <interface name="org.mpris.MediaPlayer2.Player">
    <method name="Next"/><method name="Previous"/><method name="PlayPause"/>
    <method name="Seek"><arg direction="in" name="Offset" type="x"/></method>
    <method name="SetPosition"><arg direction="in" name="TrackId" type="o"/><arg direction="in" name="Position" type="x"/></method>
    <property name="PlaybackStatus" type="s" access="read"/>
    <property name="Metadata" type="a{sv}" access="read"/>
    <property name="Position" type="x" access="read"/>
    <property name="CanGoNext" type="b" access="read"/>
    <property name="CanGoPrevious" type="b" access="read"/>
    <property name="CanSeek" type="b" access="read"/>
    <property name="CanControl" type="b" access="read"/>
  </interface>
  <interface name="test.Ctl"><method name="Set"><arg direction="in" name="Json" type="s"/></method></interface>
</node>
"""
state = {"status": "Playing", "title": NAME, "art": "", "trackid": "/t/1", "idtype": "o",
         "length": 200_000_000, "artist": "Test", "pos": 60_000_000, "cannext": True, "canprev": True, "empty": False}
state.update(json.loads(sys.argv[4]) if len(sys.argv) > 4 else {})


def metadata():
    if state["empty"]:
        return GLib.Variant("a{sv}", {})
    md = {"mpris:trackid": GLib.Variant(state["idtype"], state["trackid"]),
          "mpris:length": GLib.Variant("x", state["length"]),
          "xesam:title": GLib.Variant("s", state["title"]),
          "xesam:artist": GLib.Variant("as", [state["artist"]])}
    if state["art"]:
        md["mpris:artUrl"] = GLib.Variant("s", f"file://{ART_DIR}/{state['art']}.png")
    return GLib.Variant("a{sv}", md)


def props():
    yes = GLib.Variant("b", True)
    return {"PlaybackStatus": GLib.Variant("s", state["status"]), "Metadata": metadata(),
            "Position": GLib.Variant("x", state["pos"]), "CanGoNext": GLib.Variant("b", state["cannext"]),
            "CanGoPrevious": GLib.Variant("b", state["canprev"]), "CanSeek": yes, "CanControl": yes}


def changed(conn, names):
    p = props()
    conn.emit_signal(None, PATH, "org.freedesktop.DBus.Properties", "PropertiesChanged",
                     GLib.Variant("(sa{sv}as)", (IFACE, {n: p[n] for n in names}, [])))


def bus_name(conn, method, *args):
    conn.call_sync("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", method,
                   GLib.Variant("(su)" if args else "(s)", (BUS, *args)), None,
                   Gio.DBusCallFlags.NONE, -1, None)


def control(conn, new):
    gap = new.pop("oneby", 0)
    if gap:
        for n, (k, v) in enumerate(new.items()):
            GLib.timeout_add(n * gap, lambda k=k, v=v: bool(control(conn, {k: v})))
        return
    away = new.pop("dropfor", 0)
    if away:
        bus_name(conn, "ReleaseName")

        def back():
            state.update(new)
            bus_name(conn, "RequestName", 0)
            return False
        GLib.timeout_add(away, back)
        return
    state.update(new)
    names = {"status": "PlaybackStatus", "cannext": "CanGoNext", "canprev": "CanGoPrevious"}
    changed(conn, sorted({names.get(k, "Metadata") for k in new if k != "pos"}))


def method(conn, _sender, _path, iface, name, params, invocation):
    if iface == "test.Ctl":
        control(conn, json.loads(params.unpack()[0]))
    else:
        with open(LOG, "a", encoding="utf-8") as f:
            f.write(f"{NAME}:{name}\n")
        if name == "PlayPause":
            state["status"] = "Paused" if state["status"] == "Playing" else "Playing"
            changed(conn, ["PlaybackStatus"])
    invocation.return_value(None)


def on_bus(conn, _name):
    for iface in Gio.DBusNodeInfo.new_for_xml(XML).interfaces:
        conn.register_object(PATH, iface, method, lambda _c, _s, _p, _i, prop: props()[prop], None)


Gio.bus_own_name(Gio.BusType.SESSION, BUS, Gio.BusNameOwnerFlags.NONE, on_bus, None, None)
GLib.MainLoop().run()
