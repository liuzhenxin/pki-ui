---
id: 261210-dly
status: complete
---

# CA USB Key PIN 修复

- CA 前端 8 处 `CreatePKCS10` 调用传入本次操作的 PIN。证书导入、加密密钥对导入和失败后临时容器清理也各自传入 PIN。
- `SignData` 仍使用会话授权，更新后验证私钥前单独调用 `CheckPIN`。
- 新增 5 项回归测试。修改前 4 项页面检查复现 PIN 缺失，修改后全部通过。模拟 WebSocket 校验组包和 PIN 错误返回。
- Vitest 的 CA 模板、归档恢复和根证书测试共 104 项通过。变更文件的 ESLint 和 `npm run build:ca` 通过。现有 SKF 测试二进制的 9 项相关测试通过。
- 实体 USB Key 和已部署页面待验收。本次修改保存在工作区。

建议提交信息：`fix(ca): 随 USB Key 操作传递用户 PIN`
