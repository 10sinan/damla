#!/usr/bin/env python3
"""A tiny fake MPRIS player for tests (private session bus only).

  fake-player.py <art-dir>

Owns org.mpris.MediaPlayer2.fakeplayer with two "tracks" whose covers are
generated PNGs (vivid red and vivid blue, both with a white border so the
colour extraction has to ignore the border). Next / Previous / PlayPause /
SetPosition behave like a real player and emit PropertiesChanged.

FAKE_GAP=empty:MS | drop:MS: Next / Previous leave a gap before the new track, as
some players do: the metadata is empty, or the bus name is gone, for MS milliseconds.
FAKE_GAP=leave:MS: like empty, but first as recorded from Chrome, one signal after another: paused,
the old song without a tab and a cover, no skipping.
FAKE_GAP=chrome: no gap, but the order recorded from Chrome: the new title with the old
cover and no album, 0.5 s later the new cover, 0.6 s later the same cover in another file.
In both the track id is the same for every song, as in Chrome, where it names the tab.
"""
import os
import sys
import time

import gi

gi.require_version("Gio", "2.0")
gi.require_version("GdkPixbuf", "2.0")
from gi.repository import Gio, GLib, GdkPixbuf  # noqa: E402

ART_DIR = sys.argv[1]
IFACE = "org.mpris.MediaPlayer2.Player"
XML = """
<node>
  <interface name="org.mpris.MediaPlayer2.Player">
    <method name="Next"/><method name="Previous"/><method name="PlayPause"/>
    <method name="SetPosition"><arg direction="in" name="TrackId" type="o"/><arg direction="in" name="Position" type="x"/></method>
    <property name="PlaybackStatus" type="s" access="read"/>
    <property name="Metadata" type="a{sv}" access="read"/>
    <property name="Position" type="x" access="read"/>
    <property name="CanGoNext" type="b" access="read"/>
    <property name="CanGoPrevious" type="b" access="read"/>
    <property name="CanSeek" type="b" access="read"/>
    <property name="CanControl" type="b" access="read"/>
  </interface>
</node>
"""


def make_cover(path, body, border=(255, 255, 255), size=96, bw=10):
    data = bytearray()
    for y in range(size):
        for x in range(size):
            edge = x < bw or y < bw or x >= size - bw or y >= size - bw
            data += bytes(border if edge else body)
    pb = GdkPixbuf.Pixbuf.new_from_bytes(GLib.Bytes.new(bytes(data)), GdkPixbuf.Colorspace.RGB,
                                         False, 8, size, size, size * 3)
    pb.savev(path, "png", [], [])


ROOT_XML = """
<node>
  <interface name="org.mpris.MediaPlayer2">
    <method name="Raise"/><method name="Quit"/>
    <property name="Identity" type="s" access="read"/>
    <property name="DesktopEntry" type="s" access="read"/>
    <property name="CanQuit" type="b" access="read"/>
  </interface>
</node>
"""
ROOT_PROPS = {
    "Identity": GLib.Variant("s", os.environ.get("FAKE_IDENTITY", "Fake Player")),
    "DesktopEntry": GLib.Variant("s", os.environ.get("FAKE_DESKTOP_ENTRY", "fakeplayer")),
    "CanQuit": GLib.Variant("b", False),
}

def make_art_cover(path, top, bottom, sun, size=256):
    """An abstract "album cover" for the README pictures: a sky gradient, a soft
    sun with a glow, and dark hills. Drawn here, so no real artwork is shown."""
    import math
    data = bytearray()
    cx, cy, r = size * 0.62, size * 0.42, size * 0.17
    for y in range(size):
        t = y / (size - 1)
        sky = [top[i] + (bottom[i] - top[i]) * t for i in range(3)]
        for x in range(size):
            c = list(sky)
            d = math.hypot(x - cx, y - cy)
            glow = max(0.0, 1 - d / (r * 3.2)) ** 2 * 0.55
            c = [c[i] + (sun[i] - c[i]) * glow for i in range(3)]
            if d < r:
                edge = min(1.0, (r - d) / 1.5)
                c = [c[i] + (sun[i] - c[i]) * edge for i in range(3)]
            # two rows of hills, the front one darker
            h1 = size * (0.70 + 0.05 * math.sin(x / size * 5.0 + 1.3))
            h2 = size * (0.80 + 0.04 * math.sin(x / size * 7.0 + 4.0))
            if y > h1:
                c = [c[i] * 0.45 for i in range(3)]
            if y > h2:
                c = [c[i] * 0.45 for i in range(3)]
            data += bytes(max(0, min(255, int(v))) for v in c)
    pb = GdkPixbuf.Pixbuf.new_from_bytes(GLib.Bytes.new(bytes(data)), GdkPixbuf.Colorspace.RGB,
                                         False, 8, size, size, size * 3)
    pb.savev(path, "png", [], [])


COVERS = [os.path.join(ART_DIR, "red.png"), os.path.join(ART_DIR, "blue.png")]
if os.environ.get("FAKE_PRETTY"):
    # README pictures: drawn "artwork" instead of the flat test colours
    make_art_cover(COVERS[0], (120, 30, 90), (250, 120, 60), (255, 225, 150))
    make_art_cover(COVERS[1], (15, 25, 80), (60, 110, 200), (220, 235, 255))
else:
    make_cover(COVERS[0], (225, 45, 35))
    make_cover(COVERS[1], (30, 90, 230))

TRACKS = [
    {"title": "Yak", "artist": ["Aydın Kurtoğlu"], "album": "Heyecan", "len": 207_000_000, "art": COVERS[0]},
    {"title": "Mavi Gece", "artist": ["Test Sanatçı"], "album": "Okyanus", "len": 180_000_000, "art": COVERS[1]},
]
# FAKE_EXTRA=1: two more tracks for the music card checks, a white cover (white text must
# stay readable on its backdrop) and one without any cover
if os.environ.get("FAKE_EXTRA"):
    COVERS.append(os.path.join(ART_DIR, "white.png"))
    make_cover(COVERS[2], (250, 250, 250), border=(235, 235, 235))
    TRACKS += [
        {"title": "Kar", "artist": ["Beyaz Grup"], "album": "Kış", "len": 200_000_000, "art": COVERS[2]},
        {"title": "Kapaksız", "artist": ["Bilinmeyen"], "album": "Yok", "len": 190_000_000, "art": None},
    ]


GAP_KIND, _, GAP_MS = os.environ.get("FAKE_GAP", "").partition(":")
NAME = "org.mpris.MediaPlayer2.fakeplayer"
TAB = "/org/chromium/MediaPlayer2/TrackList/TrackA"


def bus_name(conn, method, *args):
    conn.call_sync("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", method,
                   GLib.Variant("(su)" if args else "(s)", (NAME, *args)), None,
                   Gio.DBusCallFlags.NONE, -1, None)


class Player:
    def __init__(self, conn):
        self.conn = conn
        self.idx = 0
        self.status = "Playing"
        self.base = 12_000_000
        self.t0 = time.monotonic()
        self.in_gap = False
        self.no_album = False
        self.leaving = False
        self.stale_art = None   # like real players: new title first, new cover a moment later

    def position(self):
        if self.status != "Playing":
            return self.base
        return self.base + int((time.monotonic() - self.t0) * 1e6)

    def metadata(self):
        if self.in_gap:
            return GLib.Variant("a{sv}", {})
        t = TRACKS[self.idx]
        if self.leaving:
            return GLib.Variant("a{sv}", {
                "mpris:trackid": GLib.Variant("o", "/org/mpris/MediaPlayer2/TrackList/NoTrack"),
                "mpris:length": GLib.Variant("x", t["len"]),
                "xesam:title": GLib.Variant("s", t["title"]),
                "xesam:artist": GLib.Variant("as", t["artist"]),
            })
        return GLib.Variant("a{sv}", {
            "mpris:trackid": GLib.Variant("o", TAB if GAP_KIND in ("leave", "chrome") else f"/fake/track/{self.idx}"),
            "mpris:length": GLib.Variant("x", t["len"]),
            **({"mpris:artUrl": GLib.Variant("s", "file://" + (self.stale_art or t["art"]))}
               if self.stale_art or t["art"] else {}),
            "xesam:title": GLib.Variant("s", t["title"]),
            "xesam:artist": GLib.Variant("as", t["artist"]),
            "xesam:album": GLib.Variant("s", "" if self.no_album else t["album"]),
        })

    def props(self):
        return {
            "PlaybackStatus": GLib.Variant("s", self.status),
            "Metadata": self.metadata(),
            "Position": GLib.Variant("x", self.position()),
            "CanGoNext": GLib.Variant("b", not self.leaving),
            "CanGoPrevious": GLib.Variant("b", not self.leaving),
            "CanSeek": GLib.Variant("b", True),
            "CanControl": GLib.Variant("b", True),
        }

    def changed(self, *names):
        p = self.props()
        self.conn.emit_signal(None, "/org/mpris/MediaPlayer2", "org.freedesktop.DBus.Properties",
                              "PropertiesChanged",
                              GLib.Variant("(sa{sv}as)", (IFACE, {n: p[n] for n in names}, [])))

    def chrome(self):
        self.no_album = True
        self.changed("Metadata")

        def cover(name, size, no_album):
            pb = GdkPixbuf.Pixbuf.new_from_file_at_size(TRACKS[self.idx]["art"], size, size)
            self.stale_art = os.path.join(ART_DIR, f"{self.idx}-{name}.png")
            pb.savev(self.stale_art, "png", [], [])
            self.no_album = no_album
            self.changed("Metadata")
            return False
        GLib.timeout_add(500, cover, "small", 60, True)
        GLib.timeout_add(1080, cover, "large", 96, False)

    def gap(self):
        if GAP_KIND == "chrome":
            self.chrome()
            return
        self.stale_art = None
        if GAP_KIND == "leave":
            new, self.idx = self.idx, (self.idx - 1) % len(TRACKS)
            self.status = "Paused"
            self.changed("PlaybackStatus")

            def leave():
                self.leaving = True
                for name in ("Metadata", "CanGoPrevious", "CanGoNext"):
                    self.changed(name)
                return False

            def nothing():
                self.leaving, self.idx, self.in_gap = False, new, True
                self.changed("Metadata")
                return False
            GLib.timeout_add(60, leave)
            GLib.timeout_add(700, nothing)
        elif GAP_KIND == "drop":
            bus_name(self.conn, "ReleaseName")
        else:
            self.in_gap = True
            self.changed("Metadata")

        def new_track():
            self.in_gap = False
            if GAP_KIND == "leave":
                self.status = "Playing"
                for name in ("CanGoPrevious", "CanGoNext", "Metadata", "PlaybackStatus"):
                    self.changed(name)
            elif GAP_KIND == "drop":
                bus_name(self.conn, "RequestName", 0)
            else:
                self.changed("Metadata")
            return False
        GLib.timeout_add(int(GAP_MS), new_track)

    def method(self, conn, sender, path, iface, name, params, invocation):
        if name in ("Next", "Previous"):
            self.stale_art = TRACKS[self.idx]["art"]
            self.idx = (self.idx + (1 if name == "Next" else -1)) % len(TRACKS)
            self.base, self.t0 = 0, time.monotonic()
            if GAP_KIND:
                self.gap()
                invocation.return_value(None)
                return
            self.changed("Metadata")

            def late_cover():
                self.stale_art = None
                self.changed("Metadata")
                return False
            GLib.timeout_add(200, late_cover)
        elif name == "PlayPause":
            self.base = self.position()
            self.status = "Paused" if self.status == "Playing" else "Playing"
            self.t0 = time.monotonic()
            self.changed("PlaybackStatus")
        elif name == "SetPosition":
            self.base, self.t0 = params.unpack()[1], time.monotonic()
        invocation.return_value(None)

    def get(self, conn, sender, path, iface, prop):
        return self.props()[prop]


def on_bus(conn, name):
    player = Player(conn)
    node = Gio.DBusNodeInfo.new_for_xml(XML)
    conn.register_object("/org/mpris/MediaPlayer2", node.interfaces[0], player.method, player.get, None)
    root = Gio.DBusNodeInfo.new_for_xml(ROOT_XML)
    conn.register_object("/org/mpris/MediaPlayer2", root.interfaces[0],
                         lambda conn, sender, path, iface, name, params, inv: inv.return_value(None),
                         lambda conn, sender, path, iface, prop: ROOT_PROPS[prop], None)


Gio.bus_own_name(Gio.BusType.SESSION, NAME, Gio.BusNameOwnerFlags.NONE,
                 on_bus, None, None)
GLib.MainLoop().run()
