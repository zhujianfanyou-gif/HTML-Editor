# HTML 页面编排工具

一个本地运行的 HTML 页面编排 / PPT 导入导出工具。前端为单页应用，后端为本地 Python 服务；支持页面元素编辑、AI 辅助修改、视觉批注与 PPTX 导入导出。

> 本仓库为**公开版**：不包含任何企业标准模板资产，演示数据已做脱敏处理。

## 快速开始

双击 `启动-PPTX导出.cmd` 即可启动本地服务并在浏览器打开工具。脚本会依次尝试：随附的便携 Python、`%LOCALAPPDATA%\hermes\hermes-agent\venv` 中的 Python、系统 `python`。

- 切换/试用版本：启动脚本加 `--pick` 参数，或访问 `http://127.0.0.1:18765/launcher`。
- 修改前端源码（`app/src/`）后，运行 `python app/build_editor.py` 重新构建单文件 HTML。
- 发布前检查：`python app/build_editor.py --check --test`。

## 目录结构

| 路径 | 说明 |
| --- | --- |
| `启动-PPTX导出.cmd` | 启动脚本 |
| `app/` | 前端源码（`src/`）、构建脚本、本地服务、测试（`tests/`）、依赖声明 |
| `app/vendor/edithere/` | 内嵌的 EditHere 视觉批注工作台（见下方授权说明） |
| `app/echarts.min.js` | Apache ECharts 图表库（Apache-2.0） |
| `docs/` | 交接文档、开发计划与排障记录 |

## API 密钥

Gemini / DeepSeek 等 API 密钥通过界面「API 密钥管理」录入，使用 Windows DPAPI 加密保存在系统用户目录，不随本仓库分发。

## 第三方组件与授权

详见 [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md)。要点：

- **EditHere**（`app/vendor/edithere/EditHere.html`，视觉批注工作台）：Copyright 2026 Inginnng，来源 <https://github.com/Inginnng/EditHere>，采用 **PolyForm Noncommercial License 1.0.0**（仅限非商业用途，商业使用需另行授权）。完整许可文本见 `third-party/EditHere/`。
- **Apache ECharts**：Apache License 2.0，声明见 `app/echarts-LICENSE.txt`、`app/echarts-NOTICE.txt`。

本项目本身不对上述第三方组件主张权利，保留其原始版权与许可声明。
