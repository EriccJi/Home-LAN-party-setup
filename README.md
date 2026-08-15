# 家用网吧 · Home Arcade

<p align="center">
  <img src="assets/banner.svg" alt="家用网吧 Home Arcade banner" width="860">
</p>

<p align="center">
  <a href="https://github.com/EriccJi/Home-LAN-party-setup/actions/workflows/ci.yml"><img src="https://github.com/EriccJi/Home-LAN-party-setup/actions/workflows/ci.yml/badge.svg" alt="Build"></a>
  <img src="https://img.shields.io/badge/license-MIT-green" alt="License: MIT">
  <img src="https://img.shields.io/badge/Windows-10%2B-0078D6" alt="Platform: Windows">
  <img src="https://img.shields.io/badge/i18n-9%20languages-ff69b4" alt="Languages: 9">
  <img src="https://img.shields.io/badge/Electron-31-2b2b2b" alt="Electron 31">
</p>

> **把全家的游戏收进一个界面。** 一个 Windows 桌面游戏启动器，把散落在 Steam、Epic 等各平台的游戏聚合进同一个毛玻璃风格界面，点一下就能开玩。自动扫描、倒计时提醒、游玩统计、动态壁纸——数据全留本机，不上传。

> **One hub for every game at home.** A Windows launcher that gathers titles from Steam, Epic and more into one frosted-glass interface for one-click play — with auto-scan, session timer, playtime stats and live wallpapers. All data stays local.

---

## ✨ 功能特性 / Features

- **🎮 一键开玩**：把各平台游戏聚合到一个界面，点一下直接启动（含 Steam 命令行、`.exe` 真实进程启动）。
- **🔍 自动扫描收录**：扫描 Steam / Epic / 开始菜单快捷方式；并可递归扫描 `Program Files`、Steam 库目录，甚至「扫描整个电脑」找所有游戏 `.exe`（自动过滤非游戏）。
- **🖼️ 真实图标**：加入时自动提取每个游戏 `.exe` 的图标，列表清爽好看。
- **⏳ 游玩倒计时**：开玩前自定义时长；右上角胶囊常驻显示剩余时间，点开可**暂停 / 续时 / 改时长**。时间到只提醒，不强行锁屏。
- **📊 游玩统计**：本周时长、累计时长、开玩次数，以及最常玩 Top5 可视化图表。
- **🛠️ 游戏详情**：自定义启动参数、验证游戏完整性、一键打开存档 / 截图 / 安装位置。
- **🌸 樱花粒子**：关闭任意弹窗时洒落粉色樱花花瓣，治愈系反馈。
- **🎨 动态壁纸**：内置 4 款毛玻璃主题，也支持自定义图片或视频做背景。
- **🪟 自由窗口**：无边框可缩放，右上角一键**全屏 / 退出全屏**，可后台运行（系统托盘）或最小化。
- **🌍 9 种语言**：中文（默认）、English、日本語、한국어、Español、Français、Deutsch、العربية、Português；切换即时生效并记住，阿拉伯语自动 RTL。

---

## 🚀 快速开始 / Quick Start

> 需要 **Windows 10+** 与 [Node.js](https://nodejs.org) 18+（推荐 20）。

```bash
npm install      # 安装依赖
npm start        # 启动（开发模式，直接看到界面）
```

打包成可分发的安装包（在**本机 Windows** 执行）：

```bash
npm run dist      # 生成 NSIS 安装包 + 单文件便携版（输出在 dist/）
```

---

## 📖 使用指南 / How to use

1. 打开后点右上角 **＋ 添加游戏** → 「自动扫描」会列出已装游戏，勾选即可收进来；漏掉的用「手动添加」补。
2. 点任意游戏卡片开玩；首次会问「这次玩多久」，也可「直接开，不定时」。
3. 想看剩余时间？点右上角**倒计时胶囊** → 弹窗里能暂停、改时长。
4. 想换壁纸？右下角「设置」里挑主题或选自己的图片 / 视频。
5. 想放大看？点右上角 **⤢** 一键全屏，再点一次退出。
6. 不想关游戏只想收起界面？点 **✕** 选「后台运行」，它缩到系统托盘，计时与提醒照常。

更多细节见 [使用说明.md](使用说明.md)（中文）。

---

## 🧱 架构与技术 / Architecture

基于 [Electron](https://www.electronjs.org) 构建，三层结构：

```
main.js            主进程：启动游戏、扫描、数据读写、托盘、窗口控制
preload.js         安全桥接层（contextIsolation + contextBridge）
renderer/          界面层：index.html / style.css / app.js / i18n.js
assets/            图标、横幅等资源
```

- **主进程 ↔ 渲染进程** 通过 `ipcMain` / `ipcRenderer` 通信。
- **数据只存本机**：游戏列表、游玩记录、壁纸设置都放在 `userData` 下的本地 JSON，**不联网、不上传**。
- **启动游戏**：Steam 走命令行 `-applaunch`；普通游戏用 `spawn` 从自身目录拉起 `.exe`；`.lnk` 自动解析到真实程序。

---

## 🌐 多语言 / Localization

界面文案集中在 `renderer/i18n.js`，目前支持 9 种语言。想加新语言？在 `I18N` 对象里照着加一个语言块即可，欢迎提交 PR。

---

## 🗺️ 路线图 / Roadmap

- [ ] 云同步（可选，默认关闭，仍以保护隐私为前提）
- [ ] 游戏封面图自动匹配
- [ ] 更多平台快捷方式识别（GOG、Xbox、EA App…）
- [ ] 键盘快捷键启动指定游戏
- [ ] 深色 / 浅色主题切换

欢迎在 [Issue](https://github.com/EriccJi/Home-LAN-party-setup/issues) 里提名你想要的 feature。

---

## 🤝 贡献 / Contributing

非常欢迎一起把「家用网吧」做得更好！

- 认领 [`good first issue`](https://github.com/EriccJi/Home-LAN-party-setup/labels/good%20first%20issue) 或 [`help wanted`](https://github.com/EriccJi/Home-LAN-party-setup/labels/help%20wanted)
- 阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 了解开发流程
- 参与即代表你同意 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)

---

## 📄 许可证 / License

[MIT](LICENSE) © 2026 EriccJi

---

<p align="center">
  用 ❤️ 为爱玩游戏的人打造 · Built with love for everyone who loves games.
</p>
