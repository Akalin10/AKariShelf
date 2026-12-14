# 🛡️ 安全政策（Security Policy）

## 支持维护的版本

| 版本分支 | 安全更新支持 |
| --- | --- |
| 最新 `v1.x` Stable 正式版 | 支持 |
| 最新 `v1.x-beta` 预发布版 | 视情况同步修复 |
| 旧版 / 未发布源码快照 | 不再维护 |

## 安全架构边界

- **本地解析消毒**：EPUB HTML/XHTML 与 TXT 转换内容在渲染前均经过 `DOMPurify` 清洗（禁用 `<script>`、`<iframe>`、`<object>`、`<embed>` 等危险标签），并在独立 `iframe` 中渲染。
- **翻译接口保护**：远程翻译接口强制要求 `HTTPS`（仅本机 `localhost` 允许 `HTTP`），且不会把 API 密钥发送到用户配置以外的任何域名。
- **无内置凭据**：公开仓库、构建产物与未签名 IPA 中均不包含任何 Apple Developer 证书、GitHub 令牌或翻译 API 密钥。

## 如何报告安全漏洞

> [!IMPORTANT]
> 如果您发现 XSS 绕过、EPUB 解析安全隐患、API 密钥泄漏风险或其他安全问题，**请勿直接提交公开 Issue**。

请通过以下任一私密渠道反馈：

1. **GitHub Security Advisories**（推荐）：在仓库页面点击 **Security → Advisories → Report a vulnerability**。
2. 如无法使用 Advisories，请在提交简短标题的 Issue 中请求建立私密沟通渠道，切勿在公开正文贴出可利用样本或个人密钥。

请在报告中尽量包含：
- 受影响的版本号（如 `v1.0.0`）及运行环境（iOS 版本 / 浏览器型号）
- 问题复现步骤或最小测试样本
- 潜在影响评估

我们通常会在 **72 小时内** 确认收到，并在验证修复后于安全公告和 `CHANGELOG.md` 中说明。
