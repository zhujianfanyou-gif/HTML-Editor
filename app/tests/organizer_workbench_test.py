"""Browser and MCP smoke test for concurrent editing and scoped proposals."""

import json
import re
import subprocess
import sys
from pathlib import Path
from http.server import ThreadingHTTPServer
from threading import Thread

from playwright.sync_api import expect, sync_playwright

APP_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(APP_DIR))
import pptx_export
from pptx_export import LocalServer, browser_path


FIXTURE = b"""<meta charset="utf-8"><style>
body{margin:0}.slide{width:1280px;height:720px;position:relative;background:white}
.card{position:absolute;height:70px;background:#f2f3f4;color:#111;font:20px Arial;padding:8px}
#a{left:100px;top:120px;width:150px}
#b{left:330px;top:220px;width:180px}
#c{left:750px;top:380px;width:220px}
</style><section class="slide"><div class="card" id="a">Base A</div>
<div class="card" id="b">Base B</div><div class="card" id="c">Base C</div></section>"""


class Agent:
    def __enter__(self):
        self.process = subprocess.Popen(
            [sys.executable, str(APP_DIR / "organizer_agent.py")], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        self.index = 0
        assert self.call("initialize", {"protocolVersion": "2025-06-18"})["capabilities"] == {"tools": {}}
        assert len(self.call("tools/list", {})["tools"]) >= 2
        return self

    def __exit__(self, *args):
        self.process.stdin.close()
        self.process.wait(timeout=5)

    def call(self, method, params):
        self.index += 1
        request = {"jsonrpc": "2.0", "id": self.index, "method": method, "params": params}
        self.process.stdin.write(json.dumps(request).encode() + b"\n")
        self.process.stdin.flush()
        response = json.loads(self.process.stdout.readline())
        assert response["id"] == self.index, response
        assert "result" in response, response
        return response["result"]

    def tool(self, name, **arguments):
        result = self.call("tools/call", {"name": name, "arguments": arguments})
        assert not result.get("isError"), result
        return json.loads(result["content"][0]["text"])


def run():
    with ThreadingHTTPServer(("127.0.0.1", 0), LocalServer) as server, sync_playwright() as toolkit, Agent() as agent:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = toolkit.chromium.launch(executable_path=browser_path(), args=["--disable-gpu"])
        page = browser.new_page(viewport={"width": 1650, "height": 1050})
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(f"http://127.0.0.1:{server.server_port}/")
        expect(page.locator(".ribbon-tabs [data-tool-tab]")).to_have_text(["文件","开始","插入","审阅","视图"])
        page.locator("[data-tool-tab=file]").click()
        expect(page.locator("#tools-file [data-action=append]")).to_be_visible()
        expect(page.locator("#tools-file [data-action=append] .command-icon")).to_have_count(1)
        page.locator("[data-tool-tab=insert]").click()
        expect(page.locator("#tools-insert [data-action=blank-page]")).to_be_visible()
        expect(page.locator("#tools-file [data-action=append]")).not_to_be_visible()
        page.get_by_role("button", name="折叠功能区").click()
        expect(page.locator("#tools-insert")).not_to_be_visible()
        page.get_by_role("button", name="展开功能区").click()
        expect(page.locator("#tools-insert")).to_be_visible()
        page.locator("[data-tool-tab=start]").click()
        page.locator("#files").set_input_files({"name": "fixture.html", "mimeType": "text/html", "buffer": FIXTURE})
        page.locator("[data-action=edit]").click()
        frame = page.frame_locator("#view iframe")
        a, b, c = [frame.locator("#" + name) for name in "abc"]

        def select_three():
            a.click()
            b.click(modifiers=["Control"])
            c.click(modifiers=["Control"])
            expect(page.locator("#object-selection-count")).to_contain_text("3")

        def x(item):
            return item.evaluate("(node) => node.getBoundingClientRect().left")

        select_three()
        page.locator("#arrange-menu summary").click()
        page.locator("#align-command").select_option("left")
        expect(page.locator("#status")).to_contain_text("已排列")
        assert abs(x(a) - x(b)) < 1 and abs(x(b) - x(c)) < 1
        page.locator("[data-action=undo]").click()
        assert x(a) < x(b) < x(c)
        select_three()
        if not page.locator("#align-command").is_visible():
            page.locator("#arrange-menu summary").click()
        page.locator("#align-command").select_option("distribute-x")
        expect(page.locator("#status")).to_contain_text("已排列")
        gap_left = x(b) - a.evaluate("(node) => node.getBoundingClientRect().right")
        gap_right = x(c) - b.evaluate("(node) => node.getBoundingClientRect().right")
        assert abs(gap_left - gap_right) < 1

        page.locator("[data-tool-tab=review]").click()
        page.locator("[data-action=workbench]").click()
        expect(page.locator("#ai-mode")).to_have_value("patch")
        page.locator("#ai-instruction").fill("Update A text, set A and B colors, and update C.")
        page.locator("#ai-generate").click()
        expect(page.locator("#ai-native-command")).to_have_value(re.compile(r"任务票据 \d+\.[\w-]{43}"))
        ticket = page.locator("#ai-native-command").input_value().split()[-1]
        task = agent.tool("organizer_read_task", ticket=ticket)
        ids = {target["parts"][0]:target["id"] for target in task["task"]["targets"]}
        assert set(ids) == {"Base A","Base B","Base C"}

        page.locator("#ai-close").click()
        page.locator("[data-tool-tab=start]").click()
        frame.locator(".slide").click(position={"x":1080,"y":550})
        a.click()
        expect(page.locator("#object-selection-count")).to_contain_text("1")
        page.locator("#color-menu summary").click()
        page.locator("#text-color-hex").fill("#00aa00")
        page.locator("#apply-text-color").click()
        expect(a).to_have_css("color","rgb(0, 170, 0)")
        c.click()
        page.keyboard.press("Delete")
        expect(c).not_to_be_visible()
        agent.tool("organizer_submit_proposal", ticket=ticket, result={"summary":"Tests","changes":[
            {"id":ids["Base A"],"kind":"text","part":0,"value":"AI A"},
            {"id":ids["Base A"],"kind":"style","property":"color","value":"#0000ff"},
            {"id":ids["Base B"],"kind":"style","property":"color","value":"#ff0011"},
            {"id":ids["Base C"],"kind":"text","part":0,"value":"AI C"},
        ]})
        expect(page.locator("[data-action=workbench]")).to_contain_text("待确认")
        page.locator("[data-tool-tab=review]").click()
        page.locator("[data-action=workbench]").click()
        expect(page.locator("#ai-merge-status")).to_contain_text("其中 1 项冲突")
        expect(page.locator("#ai-review-preview")).to_contain_text("目标已删除")
        expect(page.locator("#ai-review-preview input:checked")).to_have_count(2)
        page.locator("#ai-apply").click()
        expect(a).to_have_text("AI A")
        expect(a).to_have_css("color","rgb(0, 170, 0)")
        expect(b).to_have_css("color","rgb(255, 0, 17)")
        expect(c).not_to_be_visible()
        expect(page.locator("#ai-review-dialog")).not_to_be_visible()
        page.locator("[data-action=undo]").click()
        expect(a).to_have_text("Base A")
        expect(a).to_have_css("color","rgb(0, 170, 0)")
        expect(c).not_to_be_visible()
        page.locator("[data-action=redo]").click()
        expect(b).to_have_css("color","rgb(255, 0, 17)")
        b.click()
        page.locator("[data-tool-tab=start]").click()
        page.locator("#color-menu summary").click()
        page.locator("#text-color-hex").fill("#2255aa")
        page.locator("#apply-text-color").click()
        expect(b).to_have_css("color","rgb(34, 85, 170)")
        page.locator("[data-action=edit]").click()
        expect(b).to_have_css("color","rgb(34, 85, 170)")
        page.locator("[data-tool-tab=file]").click()
        with page.expect_download() as download:
            page.locator("[data-action=export]").click()
        exported = browser.new_page()
        exported.set_content(download.value.path().read_text(encoding="utf-8"))
        expect(exported.frame_locator("iframe").locator("#b")).to_have_css("color","rgb(34, 85, 170)")
        assert not errors, errors
        browser.close()
        server.shutdown()
    print("Browser alignment, distribution, MCP, concurrent manual edit, conflict, deletion and undo verified.")


if __name__ == "__main__":
    run()
