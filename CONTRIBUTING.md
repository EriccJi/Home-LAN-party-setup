# 贡献指南 / Contributing

感谢你愿意为「家用网吧 · Home Arcade」贡献力量！无论是修 Bug、加功能、润色文案还是翻译，都非常欢迎。

## 开发环境

- **系统**：Windows 10 及以上
- **运行时**：Node.js 18+（推荐 20）
- **安装依赖**：`npm install`
- **本地启动（开发模式）**：`npm start`
- **语法检查**：`npm run lint`
- **打包成安装包**：`npm run dist`（需在**本机 Windows** 执行；NSIS 安装包如需消除系统警告，可自行配置代码签名）

> 数据只存本机 `userData`，不联网、不上传，可放心调试。

## 提交 Pull Request

1. Fork 本仓库并新建分支（`git checkout -b feature/你的功能`）。
2. 改动代码，必要时补充说明。
3. 确保 `npm run lint` 通过。
4. 提交信息尽量清晰（中文、英文均可），说明「做了什么 / 为什么」。
5. 向 `main` 分支发起 Pull Request，并在描述里写清改动背景。

## 给新人的友好任务

我们会在 Issue 上标记 [`good first issue`](https://github.com/EriccJi/Home-LAN-party-setup/labels/good%20first%20issue) 与 [`help wanted`](https://github.com/EriccJi/Home-LAN-party-setup/labels/help%20wanted)，欢迎认领。
如果你不确定从哪入手，可以先从这些标签里挑一个。

## 行为准则

参与本项目即表示你同意遵守 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)。请保持友善、开放、尊重。

## 反馈渠道

- 发现问题或想要新功能？请开 [Issue](https://github.com/EriccJi/Home-LAN-party-setup/issues)。
- 提交前可先搜索是否已有类似议题，避免重复。
