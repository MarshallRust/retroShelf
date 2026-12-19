"""RetroShelf in a browser, with no window. Same app as app.py.

    python3 dev_server.py            then open http://localhost:4000
    python3 dev_server.py --hub      also run the account service on this computer
                                     (once is enough; it's remembered)
    python3 dev_server.py --setup    set up a computer with no screen from the terminal:
                                     account service, your account, and the folder to host
    python3 dev_server.py --lan      open it to your home network now
    python3 dev_server.py --debug    log every request, including polling
    python3 dev_server.py --open     open it in the browser once it's running (the start files use this)

This is also how the library laptop runs RetroShelf. Stop it with Ctrl+C.
"""
import getpass
import sys

import core
import logs
import store
import web
from server import lan_addresses


def setup(api):
    """Terminal setup for a computer without a screen (the library laptop)."""
    print("\nRetroShelf setup\n")
    if not api.hub:
        here = input("Run the account service on this computer? Everyone signs in through it. [Y/n] ").strip().lower()
        if here in ("", "y", "yes"):
            api.start_accounts_here(ip="127.0.0.1", remote=False)
        else:
            api.cfg["hub_address"] = input("Address of the computer that runs accounts (like 192.168.1.20:4000): ").strip()
            api._start()
    if not api.me:
        new = input("Create a new account? (n = sign in to one you have) [Y/n] ").strip().lower() in ("", "y", "yes")
        user = input("Username: ").strip()
        pw = getpass.getpass("Password: ")
        if new and getpass.getpass("Password again: ") != pw:
            sys.exit("The passwords didn't match.")
        r = (api.signup if new else api.login)(user, pw, ip="127.0.0.1", remote=False)
        if not r.get("ok"):
            sys.exit(r.get("error"))
        print(f"Signed in as {r['username']}.")
    if not api.cfg.get("hosting"):
        folder = input(f"Folder of games to host [{api.cfg.get('suggested_folder', '')}]: ").strip() or api.cfg.get("suggested_folder", "")
        if folder:
            name = input(f"Library name [{api.me['username']}'s library]: ").strip()
            r = api.start_hosting(folder, name or None)
            print("Hosting." if r.get("ok") else r.get("error"))
    api.save_config()
    print("Done. Share it from Settings, or keep going in a browser.\n")


def main():
    debug = "--debug" in sys.argv
    logs.setup(debug)
    log = logs.get("app")
    try:
        api = core.Api(hub_here="--hub" in sys.argv)
    except store.Unreadable as e:
        sys.exit(str(e))
    if "--setup" in sys.argv:
        setup(api)
    port = api.cfg["port"]
    server = web.WebServer(api, port=port, debug=debug, force_network="--lan" in sys.argv)
    server.start()
    print(f"\nRetroShelf: http://localhost:{port}")
    if "--lan" in sys.argv or api.wants_network():
        for ip in lan_addresses():
            print(f"On your network:  http://{ip}:{port}")
    if api.cfg["hub_here"]:
        print("Accounts are run on this computer.")
    print(f"Log file: {logs.LOG_FILE}\n")
    if "--open" in sys.argv:
        import webbrowser
        webbrowser.open(f"http://localhost:{port}")
    try:
        server.wait()
    except KeyboardInterrupt:
        log.info("Stopping")
        if api.now_playing():
            log.info("A game is still playing; leaving it running")
        server.stop()


if __name__ == "__main__":
    main()
