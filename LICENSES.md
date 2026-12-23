# 来源与授权说明（LICENSES）

## 结论

本题（#19147，desknotes Electron 桌面端跨端适配）全部代码、测试、评测脚本与文档均为本次任务
**原创编写**，不含任何第三方代码、素材、数据集或真实生产数据。可随题包一起用于
AI 模型训练与评测，并允许买家改写、加工与再分发。

## 逐项清单

| 组件 | 位置 | 来源 | 许可 |
|---|---|---|---|
| desknotes 初始实现 | `task/workspace/src/` | 原创（Node 22 标准库实现） | 随本题包交付，买家可自由使用/改写 |
| 公开测试与 Electron 模拟器 | `task/workspace/tests/` | 原创（仅用 `node:test` / `node:assert`） | 同上 |
| 参考解 | `task/solution/` | 原创 | 同上 |
| 隐藏验证器 | `task/tests/verify.py` | 原创 | 同上 |
| Rubric 判分脚本 | `task/tests/grade_rubric.py`、`rubric.yaml` | 原创 | 同上 |
| 阻断项检查脚本 | `task/tests/check_package.py`、`blocking_criteria.yaml` | 原创 | 同上 |
| 强模型试做证据 | `evidence/` | 由模型 API 真实调用生成 | 同上 |
| 运行环境 | `task/environment/Dockerfile` | 基于官方 `node:22-slim` 镜像 | 镜像遵循 Node.js 官方镜像许可（MIT/BSD 兼容） |

## 合规声明

- 无真实生产数据、无有效凭证、无个人隐私信息；测试中出现的所有路径、标识符与字符串均为
  合成内容（例如 `C:\Users\amy\...`、`/home/amy/...`）。
- 未复制任何外部开源仓库代码；不涉及需要署名或保留版权声明的第三方素材；未使用真实
  Electron 二进制或任何 npm 包（运行与测试完全依赖 Node 22 内置模块）。
- 容器镜像仅预装 Node 22 运行时，无 npm 依赖安装步骤。
