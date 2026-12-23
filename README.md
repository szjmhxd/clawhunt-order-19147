# #19147 交付包 · B5 跨端适配 · Electron 桌面端 · 专家

- 订单：`#19147`（B5 跨端适配 · Electron 桌面端 · 专家）
- 交付截止：2026-12-26 21:15（北京时间）
- 选题：**desknotes —— Electron 桌面端笔记核心的三平台适配与安全加固**（win32/darwin/linux 路径、存储校验、窗口/IPC/preload 安全默认值、菜单与生命周期）

## 一、这道题是什么

`workspace/` 是一个可运行的 Electron 笔记应用核心（纯 JavaScript，Node 22 标准库，零 npm 依赖，
测试用 Node 内置 `node:test` + 本地 Electron 模拟器）：它能保存/列出/删除笔记，菜单可派发动作，
`openExternal` 可打开链接——但路径解析只认 Windows，存储可被 `../` 穿越且无大小限制，
`nodeIntegration: true / contextIsolation: false / webSecurity: false`、多注册了可读任意文件的
`notes:read-file`、preload 暴露通用 `invoke/require`、外链不校验协议、macOS 菜单与生命周期缺失。

做题者需要在保持原有 10 个公开测试全过的前提下，把它改造成三平台可用且安全默认值的实现，
并新增覆盖跨端路径、路径穿越与安全默认值的测试；只能改 `src/` 与 `tests/`，不得引入任何依赖。

题包按 Harbor 风格组织：`task/instruction.md` 为任务书，`task/workspace` 为初始工作区，
`task/environment/Dockerfile`（`node:22-slim`）为环境，`task/solution` 为参考解，
`task/tests` 为隐藏验证器与自动判分，`task/rubric.yaml` 与 `task/blocking_criteria.yaml`
为评分与阻断标准。

## 二、文件清单

```
19147/
├── README.md                      本文件（交付说明）
├── LICENSES.md                    来源与授权说明（全部原创）
├── evidence/
│   ├── model-attempt.md           强模型真实试做记录（可读版）
│   ├── model-attempt.json         同上的结构化数据（verify + rubric 结果）
│   ├── model-output.raw.txt       模型原始输出（分段请求的完整转录）
│   ├── verify-model.json          对模型提交运行 verify.py 的完整报告
│   ├── rubric-model.json          对模型提交运行 grade_rubric.py 的完整结果
│   └── model-attempt-files/       模型改动的文件快照
└── task/
    ├── instruction.md             题面（给做题模型/人）
    ├── task.toml                  Harbor 元数据（难度/超时/资源）
    ├── rubric.yaml                评分细则（4 维 12 条，权重合计 100）
    ├── blocking_criteria.yaml     阻断项 BC1–BC7
    ├── environment/Dockerfile     可复现环境（node:22-slim，零 npm 安装）
    ├── workspace/                 初始工作区（功能可用但跨端/安全有缺陷）
    │   ├── README.md              当前接口说明
    │   ├── package.json           无任何依赖，test = node --test
    │   ├── src/{paths,store,main,preload}.js
    │   └── tests/app.test.js      10 个公开功能测试（初始全过）
    │       tests/helpers/mock-electron.js  本地 Electron 模拟器
    ├── solution/                  参考解
    │   ├── apply.sh               把参考解应用到工作区副本
    │   ├── src/{paths,store,main,preload}.js   三平台路径 + 存储校验 + 安全默认值
    │   └── tests/adaptation.test.js            11 个新增跨端/安全测试
    └── tests/                     隐藏验证器与判分
        ├── verify.py              24 项检查：功能 7 / 安全 11 / 健壮性 6
        ├── grade_rubric.py        按 rubric.yaml 自动判分（确定性、可复现）
        └── check_package.py       自动复核 BC1–BC7
```

## 三、验收标准逐条对照

| 订单验收标准 | 交付内容 |
|---|---|
| 1. 一道完整的「Electron 桌面端·跨端适配」题：任务、环境、参考解、Rubric、Blocking Criteria 齐全 | `task/instruction.md`、`task/environment/Dockerfile` + `task/workspace`、`task/solution`、`task/rubric.yaml`、`task/blocking_criteria.yaml` |
| 2. 初始 workspace 可离线运行（Node 22 内置测试运行器、本地依赖、不联网装包） | `workspace/package.json` 依赖为空，`node --test` 直接运行；Electron 由 `tests/helpers/mock-electron.js` 本地模拟 |
| 3. Rubric 准确可执行，覆盖代码质量、测试质量、修改范围、代码规范 | `rubric.yaml` 4 维 12 条（30/25/25/20），`tests/grade_rubric.py` 对每条给出确定性自动检查并能复算总分 |
| 4. 附至少一个主流强模型试做结果 | `evidence/`：MiMo v2.6-flash 真实调用、模型计划与逐文件输出、应用后跑隐藏验证器与 rubric 判分 |
| 5. 附来源与授权说明 | `LICENSES.md`：全部原创，无第三方代码/素材/隐私数据，允许用于 AI 训练与评测 |

## 四、复现方式

在解压后的 `19147/` 目录执行（需要 Node 22 与 Python ≥ 3.10，无需安装任何依赖）：

```bash
cd task

# 1) 初始 workspace：公开测试应全过（10/10）
cd workspace && node --test && cd ..

# 2) 初始 workspace 过隐藏验证器：功能 7 项通过、安全 11 项与健壮性 6 项失败 → 7/24
python tests/verify.py --workspace workspace

# 3) 应用参考解到副本，再验证：24/24
cp -r workspace /tmp/ws_ref && bash solution/apply.sh /tmp/ws_ref
python tests/verify.py --workspace /tmp/ws_ref

# 4) 自动 rubric 判分（参考解应为 100/100）
python tests/verify.py --workspace /tmp/ws_ref --json /tmp/v_ref.json
python tests/grade_rubric.py --submission /tmp/ws_ref --base workspace --verify /tmp/v_ref.json

# 5) 一键复核全部阻断项与证据完整性（BC1–BC7）
python tests/check_package.py --task-dir .
```

容器方式（构建上下文为 `task/` 目录）：

```bash
docker build -f environment/Dockerfile -t desknotes-19147 .
docker run --rm -it desknotes-19147 node --test
```

## 五、实测结果（2026-12-23，本机 Windows + Node 22.23.4 + Python 3.13）

| 对象 | 公开测试 | 隐藏验证器 verify | Rubric |
|---|---|---|---|
| 初始 workspace | 10/10 通过 | 7/24（F1–F7 全过；S1–S11、E1–E6 全失败） | 下限 |
| 参考解 | 21/21 通过 | 24/24 通过 | 100/100 |
| MiMo v2.6-flash 试做 | 见 `evidence/model-attempt.md` | 见同文件 | 见同文件 |

## 六、Rubric 一览（权重合计 100）

| 维度 | 权重 | 条目 |
|---|---|---|
| 代码质量 code_quality | 30 | CQ1 窗口/IPC/preload/外链安全默认值（10）· CQ2 三平台路径与缺环境变量错误（10）· CQ3 存储校验/排序/返回值/原子写契约（10） |
| 测试质量 test_quality | 25 | TQ1 原公开测试保留并通过（10）· TQ2 新增测试覆盖跨端/穿越/安全且在初始代码上失败（10）· TQ3 套件可独立运行（5） |
| 修改范围 change_scope | 25 | SC1 仅改 src/ 与 tests/（10）· SC2 未删/跳过原测试（10）· SC3 无第三方依赖（5） |
| 代码规范 code_style | 20 | ST1 `node --check` 通过（8）· ST2 无 eval/new Function/debugger/console.log（6）· ST3 use strict + 注释 + module.exports（6） |

## 七、交付与环境说明

- 交付渠道：平台画布交付节点 `clawhunt-order-delivery` + `POST /api/v1/problems/19147/canvas/deliver`。
- 题包为纯文本/脚本，无二进制大文件；容器仅依赖官方 `node:22-slim`，零 npm 安装，构建期自动跑公开测试自检。
- 题包与所有中间产物均可在本地复核，命令见第四节。
