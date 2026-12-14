# 📦 iOS 安装与更新教程

AKariShelf 提供两种方式在 iPhone / iPad 上使用（要求 **iOS 15.0 或更高版本**）：
1. **下载官方发布的未签名 `.ipa` 包**，通过 AltStore Classic / SideStore / Sideloadly 在本机签名安装（无需 Mac）。
2. **使用 macOS + Xcode 从源码自签编译安装**。

> [!IMPORTANT]
> 公开仓库与 GitHub Release 中的 `.ipa` 故意采用**未签名构建**（不含任何开发者证书或 Apple ID），不能在手机「文件」中直接点击安装，必须通过签名工具使用您自己的 Apple ID 签名后安装。

---

## 📱 方式一：通过 AltStore Classic 安装（推荐，支持 Windows / macOS）

1. **安装 AltServer**：前往官方指南安装 AltServer 并配置好 iTunes / iCloud 驱动（Windows）或邮件插件（macOS）：
   - https://faq.altstore.io/altstore-classic/how-to-install-altstore-windows
   - https://faq.altstore.io/altstore-classic/your-altstore
2. **在手机安装 AltStore**：通过数据线连接 iPhone 并信任电脑，用 AltServer 将 AltStore 安装到手机（全程仅在您本机输入 Apple ID，绝不会上传到 GitHub）。
3. **下载 AKariShelf 安装包**：打开 [AKariShelf Releases](https://github.com/Akalin10/AKariShelf/releases) 下载最新版本的 `AKariShelf-vX.Y.Z-unsigned.ipa`（建议同时核对 `SHA256SUMS.txt`）。
4. **导入并安装**：将 `.ipa` 发送到 iPhone「文件」App，打开 AltStore 的 **My Apps** 页面，点击左上角 **`+`** 选择该 `.ipa`，AltStore 会自动完成签名并安装。
5. **信任证书与开发者模式**：首次打开如系统提示「未受信任的开发者」，前往 **设置 → 通用 → VPN 与设备管理** 信任您的 Apple ID；iOS 16+ 如提示需要开发者模式，前往 **设置 → 隐私与安全性 → 开发者模式** 开启并重启。

### 🔄 如何更新并保留全部书籍与进度？
- 免费个人 Apple ID 签名的应用每 **7 天** 需要通过 AltServer / SideStore 刷新续签一次。

> [!WARNING]
> 更新新版本时，**不要卸载旧版应用**！只需使用**相同的 Apple ID** 通过 AltStore 直接导入新版 `.ipa` 覆盖安装，即可完整保留书架中的书籍、阅读进度、译文缓存与设置。

---

## 🔏 方式二：通过 SideStore（无需电脑无线续签）或 Sideloadly

- **SideStore**：步骤与 AltStore 类似，首次装好后可在同一 Wi-Fi + 本地 VPN 下直接无线续签与更新 `.ipa`。
- **Sideloadly**：在电脑端选择下载好的 `AKariShelf-vX.Y.Z-unsigned.ipa`，输入您的 Apple ID 点击 **Start** 即可安装（同样支持覆盖安装保留数据）。

---

## 🛠️ 方式三：使用 Mac + Xcode 源码自签安装

需要 macOS 和 Xcode 26.0 或更新版本。

```bash
git clone https://github.com/Akalin10/AKariShelf.git
cd AKariShelf
npm ci
npm run ios:sync
npm run ios:open
```

在 Xcode 中选择左侧 `App` Target → **Signing & Capabilities** → 选择您自己的 **Team**，连接真机后点击 Run（`Cmd + R`）即可。

---

## 🌐 方式四：直接作为静态网页运行（非 iOS / 桌面浏览器）

每次 Release 也会附带 `AKariShelf-vX.Y.Z-web.zip`（纯静态 `dist/` 产物），将解压后的文件部署到 HTTPS 站点根目录即可在浏览器中使用。若要本地预览，可在解压目录运行 `python -m http.server 8080 --bind 127.0.0.1`，然后打开 http://127.0.0.1:8080。
