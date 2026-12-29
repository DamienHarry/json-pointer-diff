"""Optional Playwright smoke test. Runs the exact offline HTML with synthetic inputs."""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent
URL = "https://pointer.test/"


def check(pw, engine):
    browser = getattr(pw, engine).launch(executable_path=os.getenv(engine.upper()+"_PATH") or None)
    html = (ROOT / "index.html").read_bytes()
    for lang, mode, width in [("en-US", "light", 1220), ("zh-CN", "dark", 360)]:
        ctx = browser.new_context(offline=(engine == "chromium"), locale=lang, color_scheme=mode,
                                  viewport={"width":width, "height":880})
        seen, errors = [], []
        def handle(route):
            if route.request.url == URL:
                route.fulfill(body=html, content_type="text/html; charset=utf-8")
            else:
                seen.append(route.request.url)
                route.abort()
        ctx.route("**/*", handle)
        p = ctx.new_page()
        p.on("pageerror", lambda e:errors.append(str(e)))
        p.on("console", lambda m:errors.append(m.text) if m.type == "error" else None)
        p.set_default_timeout(10000)
        p.goto(URL)
        get, click = p.locator, p.click

        def download(selector):
            with p.expect_download() as dl:
                click(selector)
            return dl.value.path().read_bytes()

        def load(side, data):
            get("#pick-"+side).set_input_files(
                {"name":side+".json", "mimeType":"application/json", "buffer":data})

        def sample(name):
            return (ROOT / "examples" / (name+".json")).read_bytes().replace(b"\r\n",b"\n")

        # Each connector must terminate at the corresponding row center,
        # including when the grid is much wider than the SVG viewBox.
        check_lines = """() => [...document.querySelectorAll(".wire")].every(path => {
          const r=path.record;
          const point=i=>path.getPointAtLength(i).matrixTransform(path.getScreenCTM());
          const center=(side,i)=>{
            const b=document.querySelectorAll(".mapSide")[side].children[i].getBoundingClientRect();
            return (b.top+b.bottom)/2;
          };
          if (r.to==null || r.from==null) return true;
          return Math.abs(point(0).y-center(0,r.from))<1.5 &&
            Math.abs(point(path.getTotalLength()).y-center(1,r.to))<1.5;
        })"""
        expect(get("#rows tr")).to_have_count(5)
        assert get("#metrics strong").all_text_contents() == ["5","1","2","1","1"]
        for w in [320,375,390,690,840,900,1024,1320,width]:
            p.set_viewport_size({"width":w,"height":900})
            assert p.evaluate("document.documentElement.scrollWidth") == w
            assert p.evaluate(check_lines), w
        click("#positional")
        expect(get("#rows tr")).to_have_count(12)
        click("#keyed")
        get(".mapSide .item.moved").last.click()
        expect(get("#rows tr")).to_have_count(3)
        expect(get("#traced")).to_contain_text("A[2] → B[0]")
        get("#query").fill("/2/bay")
        expect(get("#rows tr")).to_have_count(1)
        for selector, name in [("#patch","patch"),("#undo","undo"),("#counts","summary"),("#export","changes")]:
            assert download(selector) == sample(name)
        click("#all")
        click("#sequence > summary")
        expect(get("#commands li")).to_have_count(5)
        expect(get("#commands li").nth(1)).to_contain_text("move  /stops/2 → /stops/0", use_inner_text=False)
        click("#preview-back")
        click("#guard")
        expect(get("#commands li")).to_have_count(6)
        assert json.loads(download("#undo"))[0] == {"op":"test","path":"","value":json.loads(sample("after"))}
        click("#language")
        assert get("html").get_attribute("lang") == ("en" if lang.startswith("zh") else "zh-CN")
        expect(get("#commands li")).to_have_count(6)
        click("#language")
        click("#swap")
        expect(get("#rows tr")).to_have_count(5)
        assert json.loads(download("#patch"))[0]["value"] == json.loads(sample("after"))
        click("#example")
        assert not get("#guard").is_checked()
        assert json.loads(download("#patch"))[0]["path"] == "/tags/1"
        click("#stops")
        # A user import clears both samples. A failed read cannot export old results.
        load("before", b'[{"id":"fox"},{"id":"fox"}]')
        expect(get("#after")).to_have_value("")
        expect(get("#patch")).to_be_disabled()
        load("after", b'[{"id":"fox"}]')
        expect(get("#patch")).to_be_enabled()
        click("#keyed")
        expect(get("#status")).to_contain_text("A[0] / A[1]")
        expect(get("#undo")).to_be_disabled()
        assert "fox" not in get("#status").inner_text()
        load("before",b"\xff")
        expect(get("#status")).to_contain_text("UTF-8")
        expect(get("#counts")).to_be_disabled()
        load("before",b'[{"id":"fox"}]')
        expect(get("#counts")).to_be_enabled()
        load("after",b'{"secret": 1.000000000000000001}')
        expect(get("#status.error")).to_be_visible()
        expect(get("#export")).to_be_disabled()
        click("#clear")
        assert not get("#key-form").is_visible()
        canary = "unique-needle-42831"
        rows = [{"id":canary+"-"+str(i),"field":i} for i in range(228)]
        rows[100]["id"] = '<img src=x onerror="alert(1)">'
        load("before", json.dumps(rows).encode())
        load("after", json.dumps(rows[::-1]).encode())
        expect(get("#patch")).to_be_enabled()
        click("#keyed")
        expect(get("#ledger button")).to_have_count(10)
        click("#links .pages button:last-child")
        expect(get("#ledger button").first).to_contain_text(canary+"-10")
        get("#lookup").fill("<img")
        expect(get("#ledger button")).to_have_count(1)
        click("#ledger button")
        expect(get("#traced")).to_contain_text("A[100] → B[127]")
        assert get("img").count() == 0
        click("#all")
        click("#next")
        click("#next")
        expect(get("#rows tr")).to_have_count(27)
        click("#sequence > summary")
        click("#cmd-next")
        assert get("#commands").get_attribute("start") == "101"
        raw = download("#counts")
        assert canary.encode() not in raw and b"field" not in raw
        assert json.loads(raw)["moved"] == 227 and not json.loads(raw)["contentChanged"]
        click("#clear")
        assert canary not in p.locator("body").inner_text()
        assert p.evaluate("document.documentElement.scrollWidth")==width
        assert not errors and not seen,(errors,seen)
        ctx.close()
        print(engine, lang, "OK · map, patches, CLI parity, import, privacy and pagination",flush=True)
    browser.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        check(pw, os.getenv("TEST_ENGINE","chromium"))
