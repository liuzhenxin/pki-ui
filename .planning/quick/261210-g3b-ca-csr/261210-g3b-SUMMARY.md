---
id: 261210-g3b
status: complete
---

# CA 双证书 CSR 的加密私钥格式选择

- SM2 双证书签发切换到 PKCS10 CSR 时保留根证书和模板。CSR 输入区可选择 GM/T 0009-2023（默认）或 GM/T 0016-2023（SKF）。
- 沿用 `encryptionKeyFormat` 和后端返回的信封元数据，文件分别为 `enc.gmt0009.der` 和 `enc.gmt0016.blob`。后端返回其他格式时在签发结果中显示提示，并保留原始下载。
- 修改前 Playwright 复现格式选项不可见和切换 CSR 后根证书选项丢失。修改后 CA 签发浏览器测试 10 项、模板单元测试 91 项、后端信封与 CMP 测试 49 项通过。目标 ESLint 与 CA 和 KMC 租户的 Portal 构建通过。
- `10.10.10.128` 的现网双证书接口 OpenAPI 请求模型缺少 `encryptionKeyFormat`，结果模型缺少 `envelopeVersion`。两种格式的实机签发待后端升级后验收，本次前端改动保存在工作区。

建议提交信息为 `fix(ca): 完善双证书 CSR 加密私钥格式选择`。
