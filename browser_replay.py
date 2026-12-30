"""Check three-file replay offline using synthetic inputs and the CLI as a cross-check."""
import json
import os
from pathlib import Path
import subprocess

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent
URL = "https://pointer.test/"


def cli(fmt, scope=None, conflict=False):
    args = ["node", "jptr.cjs", "examples/before.json", "examples/edit.json",
            "--array", "/stops", "--onto", "examples/" + ("collision" if conflict else "current") + ".json",
            "--format", fmt]
    if scope:
        args.extend(["--scope", scope])
    result = subprocess.run(args, cwd=ROOT, capture_output=True, timeout=15)
    assert result.returncode == int(conflict), result.stderr
    return result.stdout


def run(browser, engine, lang, width, theme):
    html = (ROOT / "index.html").read_bytes()
    errors, other = [], []
    # Deliberately override browser locale with the demo link.
    ctx = browser.new_context(locale="en-US" if lang == "zh" else "zh-CN",
                              color_scheme=theme, offline=(engine == "chromium"),
                              viewport={"width": width, "height": 870})
    def handle(route):
        if route.request.url == URL:
            route.fulfill(body=html, content_type="text/html; charset=utf-8")
        else:
            other.append(route.request.url)
            route.abort()
    ctx.route("**/*", handle)
    page = ctx.new_page()
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.set_default_timeout(9000)
    get, click, fill = page.locator, page.click, page.fill

    def check_widths():
        for w in [320, 375, 480, 684, 771, 900, 918, 1040, 1270, width]:
            page.set_viewport_size({"width": w, "height": 900})
            assert page.evaluate("document.documentElement.scrollWidth") == w, (engine, lang, w)

    def download(action):
        with page.expect_download() as dl:
            click("#save-" + {"patch": "replay", "undo": "reverse"}.get(action, action))
        assert dl.value.suggested_filename == "replay-" + action + ".json"
        return dl.value.path().read_bytes()

    def load(key, raw):
        get("#pick-three-" + key).set_input_files(
            {"name": key + ".json", "mimeType": "application/json", "buffer": raw})

    page.goto(URL + "#drift-" + lang)
    expect(get("html")).to_have_attribute("lang", "zh-CN" if lang == "zh" else "en")
    expect(get("#two-docs")).to_be_hidden()
    expect(get("#edit-three")).to_be_hidden()
    assert get("#story .place").all_text_contents() == ["HILL", "PARK", "HILL"]
    assert get("#story .where").all_text_contents() == ["/stops/2/bay", "/stops/2/bay", "/stops/0/bay"]
    check_widths()
    assert download("summary") == cli("summary")
    assert download("copy") == cli("merged")
    click("#trip-preview summary")
    for scope, button in [("document", "whole"), ("fields", "fields")]:
        click("#check-" + button)
        click("#language")
        expect(get("#check-" + button)).to_have_attribute("aria-pressed", "true")
        assert download("patch") == cli("patch", scope)
        assert download("undo") == cli("undo", scope)
        expect(get("#preview-body")).to_contain_text("/stops/0/bay")
    click("#collision-demo")
    expect(get("#refuse")).to_be_visible()
    expect(get("#replay-export")).to_be_hidden()
    for action in ["replay", "reverse", "copy"]:
        expect(get("#save-" + action)).to_be_disabled()
    assert download("summary") == cli("summary", conflict=True)
    click("#open-three")
    check_widths()

    # Opening an input clears the entire example, including its selectors.
    load("c", b"\xff")
    expect(get("#replay-error")).to_be_visible()
    for key in "abc":
        expect(get("#file-" + key)).to_have_value("")
    expect(get("#root-three")).to_have_value("")
    token = "offline-only-\u202e</bdi><i>custom</i>" + "测试" * 35
    name = "a/b~" + "k" * 80
    before = [{"id": token, name: 3, "x": {"y": 1}}, {"id": 0, name: 5},
              {"id": "0", name: 9}, {"id": "gone", name: 1}]
    edit = [{"id": token, name: 5, "x": {"y": 2}}, {"id": 0, name: 0},
            {"id": "0", name: 2}, {"id": "gone", name: 2}]
    current = [{"id": "0", name: 3}, {"id": token, name: 3, "x": None}, {"id": 0, name: 0}]
    for key, data in zip("abc", [before, edit, current]):
        load(key, json.dumps(data).encode())
        expect(get("#file-" + key)).to_have_value(json.dumps(data))
    expect(get("#group-filters")).to_be_visible()
    raw = download("summary")
    s = json.loads(raw)
    assert b"offline-only-" not in raw and b"a/b" not in raw
    assert [s[k] for k in ("ready", "already", "missing", "conflict", "parent")] == [1] * 5
    expect(get("#story i")).to_have_count(0)
    expect(get("#story .place").first).to_contain_text("\\u202e")
    click("#story details summary")
    expect(get("#story pre")).to_contain_text("a~1b~0")
    expect(get("#story pre")).to_contain_text("\\u202e")
    check_widths()
    click("#blocked-three")
    expect(get("#step-count")).to_have_text("1 / 3")
    click("#step-next")
    click("#step-next")
    expect(get("#step-next")).to_be_disabled()
    click("#step-prev")
    expect(get("#step-count")).to_have_text("2 / 3")
    click("#wrong-three")
    expect(get("#step-count")).to_have_text("1 / 4")
    assert download("summary") == raw
    fill("#file-c", json.dumps(before + before[:1]))
    expect(get("#read-three")).to_be_hidden()
    click("#rehearse")
    expect(get("#replay-error")).to_be_visible()
    assert token not in get("#replay-error").inner_text()
    fill("#file-c", json.dumps(edit))
    get("#key-three").press("Enter")
    expect(get("#replay-export")).to_be_hidden()
    assert json.loads(download("summary"))["already"] == 5
    fill("#file-a", json.dumps(edit))
    click("#rehearse")
    assert json.loads(download("summary"))["fields"] == 0

    # An outstanding file promise must not override a newer edit or a reset.
    page.evaluate("""() => {
      window.delayed = [];
      const read = File.prototype.arrayBuffer;
      File.prototype.arrayBuffer = function() {
        if (this.name !== "c.json") return read.call(this);
        return new Promise(resolve => delayed.push(() => resolve(read.call(this))));
      };
    }""")
    load("c", b'[{"id":"old"}]')
    expect(get("#read-three")).to_be_hidden()
    fill("#file-c", "[]")
    page.evaluate("delayed.shift()()")
    click("#rehearse")
    expect(get("#file-c")).to_have_value("[]")
    load("c", b'[{"id":"old"}]')
    click("#clear-three")
    page.evaluate("delayed.shift()()")
    expect(get("#file-c")).to_have_value("")
    assert "offline-only-" not in get("body").inner_text()
    expect(get("#story")).to_have_text("")
    expect(get("#preview-body")).to_have_text("")

    # Start with a new A/B pair. Return to it without changing their originals.
    click("#try-c")
    click("#clear")
    fill("#before", json.dumps(before))
    fill("#after", json.dumps(edit))
    click("#keyed")
    click("#try-c")
    expect(get("#file-a")).to_have_value(json.dumps(before))
    expect(get("#file-b")).to_have_value(json.dumps(edit))
    fill("#file-c", json.dumps(before))
    click("#rehearse")
    expect(get("#check-whole")).to_have_attribute("aria-pressed", "true")
    assert json.loads(download("copy")) == edit
    click("#try-c")
    expect(get("#before")).to_have_value(json.dumps(before))
    click("#try-c")
    expect(get("#file-c")).to_have_value(json.dumps(before))
    click("#try-c")
    click("#clear")
    for key in "abc":
        expect(get("#file-" + key)).to_have_value("")
    assert not page.evaluate("""[...document.querySelectorAll('input,textarea')].some(
        el => el.value.includes('offline-only-'))""")
    assert not page.evaluate("localStorage.length || sessionStorage.length")
    assert "offline-only-" not in page.url
    assert not errors and not other, (errors, other)
    ctx.close()
    print(engine, lang, "OK · replay, CLI parity, conflicts, file races and privacy", flush=True)


if __name__ == "__main__":
    engine = os.getenv("TEST_ENGINE", "chromium")
    with sync_playwright() as pw:
        browser = getattr(pw, engine).launch(executable_path=os.getenv(engine.upper()+"_PATH") or None)
        for params in [("en", 1220, "light"), ("zh", 360, "dark")]:
            run(browser, engine, *params)
        browser.close()
