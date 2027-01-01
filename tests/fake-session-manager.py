#!/usr/bin/env python3
"""org.gnome.SessionManager for tests/awake-lock-body.sh: only counts inhibitors.

The file given as argument always holds the cookies that are active right now.
"""
import sys

import gi

gi.require_version("Gio", "2.0")
from gi.repository import Gio, GLib

XML = """<node><interface name="org.gnome.SessionManager">
<method name="Inhibit"><arg type="s" direction="in"/><arg type="u" direction="in"/>
<arg type="s" direction="in"/><arg type="u" direction="in"/><arg type="u" direction="out"/></method>
<method name="Uninhibit"><arg type="u" direction="in"/></method>
</interface></node>"""
active = []
last = 0


def save():
    with open(sys.argv[1], "w", encoding="utf-8") as f:
        f.write(",".join(map(str, active)))


def call(_conn, _sender, _path, _iface, method, params, invocation):
    global last
    if method == "Inhibit":
        last += 1
        active.append(last)
        invocation.return_value(GLib.Variant("(u)", (last,)))
    else:
        cookie = params.unpack()[0]
        if cookie in active:
            active.remove(cookie)
        invocation.return_value(None)
    save()


def on_bus(conn, _name):
    iface = Gio.DBusNodeInfo.new_for_xml(XML).interfaces[0]
    conn.register_object("/org/gnome/SessionManager", iface, call, None, None)


save()
Gio.bus_own_name(Gio.BusType.SESSION, "org.gnome.SessionManager", Gio.BusNameOwnerFlags.NONE,
                 on_bus, None, None)
GLib.MainLoop().run()
