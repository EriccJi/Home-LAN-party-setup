# 家用网吧 · Home Arcade

一个 Windows 桌面游戏启动器，把散落在 Steam、Epic 等各平台的游戏收进同一个毛玻璃风格界面，点一下就能开玩。支持自动扫描收录、自动提取图标、自定义游玩时长与倒计时提醒、后台运行、游玩统计、游戏验证与启动参数，还能用图片或视频做动态壁纸。数据只存本机，不上传。双击启动脚本即用。

A Windows game launcher that gathers titles from Steam, Epic and more into one frosted-glass hub for one-click play. Auto-scan with real icons, custom session timer with reminders, background/tray mode, playtime stats, game verification, launch args, and image/video wallpapers. All data stays local. Just double-click to run.

## 快速开始 / Quick Start

1. 安装依赖：`npm install`
2. 启动：`npm start`（或双击 `启动家用网吧.bat`）
3. 打包成安装包（可选）：`npm run dist`

Requires [Node.js](https://nodejs.org) and Windows.

## 功能 / Features

- 自动扫描 Steam / Epic / 开始菜单已装游戏，手动补漏
- 自动提取每个游戏的 `.exe` 真实图标
- 开玩前自定义时长，右上角倒计时，点击可暂停/续时/改时长
- 后台运行（系统托盘）/ 最小化
- 游玩统计：本周时长、累计、最常玩 Top5
- 游戏详情：启动参数、验证完整性、打开存档/截图/安装位置
- 毛玻璃界面 + 内置/自定义图片/视频动态壁纸
- 关闭弹窗粒子破碎动效

## 技术 / Tech

基于 [Electron](https://www.electronjs.org) 构建，所有数据（游戏列表、游玩记录、壁纸）仅存储于本机，不联网、不上传。

## 目录结构 / Structure

```
main.js              主进程：启动游戏、扫描、数据、托盘
preload.js           安全桥接层
renderer/            界面（index.html / style.css / app.js）
assets/              图标等资源
启动家用网吧.bat      一键启动脚本
使用说明.md           中文使用说明
```
