# Muscle Atlas 3D — 离线独立应用（PWA）使用与维护指南

本项目是**纯静态、零构建、可离线运行**的 3D 健身解剖与肌肉力线学习应用（总大小约 9.8 MB），已配置完整 PWA 支持，可同时作为独立全屏 App 安装到 **iPhone（iOS）** 和 **安卓手机 / 电脑**，无需 App Store 审核、无需 iPhone 7 天重签。

- **GitHub 仓库**：https://github.com/BitStrawber/muscle-atlas-3d
- **GitHub Pages 地址**（开启 Pages 后生效）：https://bitstrawber.github.io/muscle-atlas-3d/

---

## 目录结构

```text
muscle-atlas-3d/
├── index.html             # 应用入口与 PWA 元信息
├── manifest.webmanifest   # 应用名称（Muscle Atlas 3D）、图标、全屏模式
├── sw.js                  # 双层离线缓存与自动更新 Service Worker
├── styles.css             # 桌面 + 手机端响应式样式
├── .nojekyll              # 告知 GitHub Pages 跳过 Jekyll 直接托管静态文件
├── .gitignore             # 忽略系统临时文件
├── icons/                 # 桌面图标（180 / 192 / 512 / maskable）
├── js/                    # 控制器、力线引擎、姿势解算与动作目录
├── assets/                # BodyParts3D 医学 3D 骨骼肌肉模型与单杠
└── vendor/                # 本地 Three.js r170 引擎
```

---

## 一、单仓库隔离推送到 GitHub（不授予跨仓库权限）

为了避免任何工具访问账号下的其他仓库，建议使用 **Fine-grained Personal Access Token（仅授权 `muscle-atlas-3d` 单个仓库）** 推送：

1. 打开 GitHub：**Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**
   - **Repository access**：选择 **Only select repositories** → 只勾选 `BitStrawber/muscle-atlas-3d`
   - **Permissions → Repository permissions → Contents**：选择 **Read and write**
   - 点击 **Generate token** 并复制生成的令牌（形如 `github_pat_...`）
2. 在项目目录执行推送：
   ```bash
   cd /Users/xiechenxi/Desktop/practice
   git push -u origin main
   ```
   - `Username` 填：`BitStrawber`
   - `Password` 粘贴：刚才生成的 Fine-grained Token
3. 开启 **GitHub Pages**：
   打开仓库 **Settings → Pages → Build and deployment** → Source 选 `Deploy from a branch`，Branch 选 `main` / `/ (root)` → 点击 **Save**。
   约 1 分钟后即可通过 **https://bitstrawber.github.io/muscle-atlas-3d/** 访问并分享！

---

## 二、手机端如何安装成独立 App

> 提示：请用手机**自带浏览器**打开链接（**不要**在微信内置浏览器里点安装，点右上角「在浏览器中打开」）。

### iPhone / iPad（Safari）
1. 使用 **Safari** 打开 `https://bitstrawber.github.io/muscle-atlas-3d/`，等待首次加载完成（会自动离线缓存 3D 模型）。
2. 点击底部工具栏的 **分享按钮（⎋）**（或点击顶栏「安装App」查看图文提示）。
3. 向下滑动选择 **「添加到主屏幕」** → **「添加」**。
4. 返回桌面即可看到 **Muscle Atlas 3D** 图标，点击全屏独立启动，**断网也能用**。

### 安卓手机（Chrome / Edge / 系统浏览器）
1. 打开链接等待首次加载完成。
2. 点击顶栏右侧亮起的 **「安装App」** 按钮（或点击浏览器菜单 `⋮` → **「安装应用」/「添加到主屏幕」**）。
3. 确认后桌面会生成 **Muscle Atlas 3D** 独立 App 图标，全屏运行且支持离线使用。

---

## 三、以后修改内容怎么更新？

1. 修改代码或动作配置（如 `js/fitnessCatalog.js`、`styles.css`）。
2. 打开 **`sw.js`**，把第 6 行版本号加一：
   ```js
   const APP_VERSION = '1.0.1'; // 原为 '1.0.0'
   ```
   - 只改代码/动作/界面时**不用改** `ASSET_CACHE`，手机端更新只需下载几十 KB，免重下 8 MB 模型！
   - 如果替换了 `assets/` 里的 3D 模型或 `icons/` 图标，顺便把第 8 行改为 `muscle-atlas-assets-v2`。
3. 提交并推送：
   ```bash
   git add .
   git commit -m "Update exercises and styles"
   git push
   ```
4. 已安装到 iPhone 和安卓的 App 下次联网打开时，会自动检测到新版本并弹出 **「发现新版本，点击即可升级 · 立即更新」**，点击即可完成升级，无需重新安装。

---

## 四、资产许可说明

- 3D 解剖资产来源：[human-muscle-rig](https://github.com/robin38n/human-muscle-rig) 与 **BodyParts3D**（CC BY 4.0，请保留署名）。
