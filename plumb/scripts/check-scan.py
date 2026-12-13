"""Run from plumb/ after npm run build. Requires Chrome and Python playwright."""
from argparse import ArgumentParser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright, expect


class StaticSite(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory="dist", **kwargs)


def test(browser, files):
    page = browser.new_page(viewport={"width": 1512, "height": 965})
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.goto(f"http://127.0.0.1:{server.server_port}")
    page.locator('input[type="file"]').first.set_input_files(files)
    page.get_by_text("Build room from 4 photos", exact=True).click(timeout=120_000)
    clear = page.get_by_text("Clear furniture", exact=True)
    clear.click(timeout=300_000)
    toggle = page.get_by_text("Photo textures", exact=True)
    expect(toggle).to_have_attribute("aria-pressed", "true")
    print(toggle.get_attribute("title"))
    stage = page.locator("canvas.stage-canvas")
    stage.wait_for()
    toggle.click()
    expect(toggle).to_have_attribute("aria-pressed", "false")
    toggle.click()
    page.get_by_text("Photos", exact=True).first.click()
    page.get_by_text("Room", exact=True).first.click()
    bounds = stage.bounding_box()
    x = bounds["x"] + bounds["width"] / 2
    y = bounds["y"] + bounds["height"] / 2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 210, y + 45, steps=8)
    page.mouse.up()
    expect(toggle).to_have_attribute("aria-pressed", "true")
    assert not errors, errors
    print("Room scan and controls passed")


if __name__ == "__main__":
    parser = ArgumentParser(description="Supply four room views in clockwise order with visible wall or floor.")
    parser.add_argument("files", type=Path, nargs=4)
    args = parser.parse_args()
    with ThreadingHTTPServer(("127.0.0.1", 0), StaticSite) as server, sync_playwright() as p:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with p.chromium.launch(channel="chrome", args=["--enable-unsafe-swiftshader"]) as chrome:
                test(chrome, args.files)
        finally:
            server.shutdown()
