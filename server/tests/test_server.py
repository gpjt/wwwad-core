"""The server over a real network socket, with real WebSocket clients."""

import asyncio
import json
import urllib.error
import urllib.request
from pathlib import Path

import pytest
from websockets.asyncio.client import connect
from websockets.exceptions import ConnectionClosed, InvalidStatus

from wwwad_server.app import Server
from wwwad_server.place import load_place

REPO = Path(__file__).resolve().parents[2]
PLACE = load_place(REPO / "scenes" / "amagasa" / "place.json")


def run_with_server(test, page_path=None, allowed_origins=()):
    """Start a server on a free port, run ``await test(port)``, stop the server."""

    async def main():
        server = Server(PLACE, page_path, allowed_origins)
        async with server.listen("127.0.0.1", 0) as listener:
            port = listener.sockets[0].getsockname()[1]
            await asyncio.wait_for(test(port), timeout=10)

    asyncio.run(main())


async def receive(socket, type):
    """Wait for the next message of one type, skipping any others."""
    while True:
        message = json.loads(await asyncio.wait_for(socket.recv(), timeout=2))
        if message["type"] == type:
            return message


async def say_hello(socket, name, p=None):
    hello = {"type": "hello", "v": 1, "appearance": {"name": name, "colour": "#ff2e88"}}
    if p is not None:
        hello["at"] = {"p": p, "yaw": 0}
    await socket.send(json.dumps(hello))
    return await receive(socket, "welcome")


def test_two_visitors_see_each_other_move_talk_and_leave():
    async def test(port):
        url = f"ws://127.0.0.1:{port}/ws"
        async with connect(url) as ada:
            welcome = await say_hello(ada, "Ada", [0.6, 0, 58])
            assert welcome["people"] == []

            async with connect(url) as ben:
                welcome = await say_hello(ben, "Ben", [0.6, 0, 55])
                assert [person["appearance"]["name"] for person in welcome["people"]] == ["Ada"]
                joined = await receive(ada, "join")
                assert joined["appearance"] == {"name": "Ben", "colour": "#ff2e88"}
                assert joined["p"] == [0.6, 0.0, 55.0]

                await ben.send(json.dumps({"type": "move", "p": [0.8, 0, 54.5], "yaw": 30}))
                moved = await receive(ada, "move")
                assert (moved["id"], moved["p"], moved["yaw"]) == (joined["id"], [0.8, 0.0, 54.5], 30.0)

                await ada.send(json.dumps({"type": "say", "text": "let's head over to the palazzo"}))
                for socket in (ada, ben):
                    said = await receive(socket, "say")
                    assert said["text"] == "let's head over to the palazzo"
                    assert said["id"] == welcome["people"][0]["id"]

            left = await receive(ada, "leave")
            assert left["id"] == joined["id"]

    run_with_server(test)


def test_a_watcher_sees_figures_but_no_names_or_words():
    async def test(port):
        url = f"ws://127.0.0.1:{port}/ws"
        async with connect(url) as ada:
            await say_hello(ada, "Ada", [0.6, 0, 58])
            async with connect(url) as watcher:
                watching = await receive(watcher, "watching")
                [person] = watching["people"]
                assert person["appearance"]["name"].startswith("Denizen ")
                assert (await receive(ada, "watchers"))["n"] == 1

                await ada.send(json.dumps({"type": "say", "text": "a secret"}))
                said = await receive(watcher, "say")
                assert (said["id"], said["text"]) == (person["id"], "…")

                await ada.send(json.dumps({"type": "move", "p": [0.8, 0, 57.5], "yaw": 30}))
                assert (await receive(watcher, "move"))["p"] == [0.8, 0.0, 57.5]
            assert (await receive(ada, "watchers"))["n"] == 0

    run_with_server(test)


def test_errors_come_back_to_the_sender():
    async def test(port):
        async with connect(f"ws://127.0.0.1:{port}/ws") as socket:
            await socket.send("this is not json")
            assert (await receive(socket, "error"))["code"] == "bad_message"
            await socket.send(json.dumps({"type": "say", "text": "hi"}))
            assert (await receive(socket, "error"))["code"] == "not_here"

    run_with_server(test)


def test_an_oversized_frame_closes_the_connection():
    async def test(port):
        async with connect(f"ws://127.0.0.1:{port}/ws") as socket:
            await receive(socket, "watching")
            await socket.send("x" * 100_000)
            with pytest.raises(ConnectionClosed):
                await asyncio.wait_for(socket.recv(), timeout=2)

    run_with_server(test)


def test_a_page_on_another_site_cannot_open_a_websocket():
    async def test(port):
        url = f"ws://127.0.0.1:{port}/ws"
        with pytest.raises(InvalidStatus) as refused:
            async with connect(url, origin="https://elsewhere.example"):
                pass
        assert refused.value.response.status_code == 403

        async with connect(url, origin=f"http://127.0.0.1:{port}") as socket:  # the page this server serves
            await say_hello(socket, "Ada")
        async with connect(url, origin="https://friend.example") as socket:    # listed with --allow-origin
            await say_hello(socket, "Ben")

    run_with_server(test, allowed_origins=["https://friend.example"])


def fetch(url):
    try:
        with urllib.request.urlopen(url, timeout=5) as response:
            return response.status, response.headers.get("Content-Type"), response.read()
    except urllib.error.HTTPError as error:
        return error.code, error.headers.get("Content-Type"), error.read()


def test_the_page_is_served_and_nothing_else(tmp_path):
    page = tmp_path / "index.html"
    page.write_text("<!DOCTYPE html><title>雨傘通り</title>", encoding="utf-8")

    async def test(port):
        base = f"http://127.0.0.1:{port}"
        status, content_type, body = await asyncio.to_thread(fetch, base + "/")
        assert (status, content_type) == (200, "text/html; charset=utf-8")
        assert body.decode("utf-8") == "<!DOCTYPE html><title>雨傘通り</title>"

        status, _, _ = await asyncio.to_thread(fetch, base + "/index.html?x=1")
        assert status == 200
        for path in ("/secret", "/../pyproject.toml", "/index.html/../../etc/passwd"):
            status, _, _ = await asyncio.to_thread(fetch, base + path)
            assert status == 404, path

    run_with_server(test, page_path=page)


def test_without_a_page_the_root_is_not_found():
    async def test(port):
        status, _, _ = await asyncio.to_thread(fetch, f"http://127.0.0.1:{port}/")
        assert status == 404

    run_with_server(test)
