"""RetroShelf in its own window.

    python3 app.py            the normal app
    python3 app.py --debug    also log every request the page makes

The window shows the same page dev_server.py serves, from RetroShelf's own
web server on this computer (see web.py), so a remote, the window and the
preview all work the same way.
"""
import sys

import webview

import core
import logs
import store
import web


def main():
    debug = "--debug" in sys.argv
    logs.setup(debug)
    log = logs.get("app")
    try:
        api = core.Api()
    except store.Unreadable as e:
        sys.exit(str(e))
    server = web.WebServer(api, port=api.cfg["port"], debug=debug)
    server.start()
    log.info("RetroShelf started on %s", api.cfg["device_name"])
    webview.create_window("RetroShelf", f"http://127.0.0.1:{api.cfg['port']}/",
                          width=1280, height=820, min_size=(800, 560))
    # private_mode off keeps the sign-in cookie between launches
    webview.start(private_mode=False, storage_path=str(core.HERE / "window-data"))
    if api.now_playing():
        log.info("Window closed while a game is still playing; leaving it running")
    server.stop()


if __name__ == "__main__":
    main()
