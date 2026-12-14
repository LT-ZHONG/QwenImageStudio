# Qwen Image Studio

个人 AI 图片编辑工作台：React 前端 + FastAPI 后端，推理由本机 ComfyUI（Qwen Image 2.1）完成。
上传图片 → 输入编辑指令 → 实时进度 → 结果对比/下载；历史记录与图片资产保存在本地。

```
浏览器 ── HTTP / WebSocket ──▶ FastAPI (:8000) ── HTTP / WebSocket ──▶ ComfyUI (:8188)
                                │  SQLite (WAL) + storage/ 文件
                                └─ 任务队列（asyncio.Queue + 单 Worker）
```

## 目录

| 路径 | 说明 |
|---|---|
| `backend/` | FastAPI 应用、Alembic 迁移、测试；`workflows/` 为 ComfyUI API Workflow，`workflow_mapping.json`（图生图）和 `workflow_mapping_t2i.json`（文生图，没有输入图时使用）为节点/参数映射 |
| `frontend/` | Vite + React + TypeScript + Tailwind + shadcn/ui |
| `deploy/` | systemd 单元模板、安装脚本、冒烟检查 |
| `backend/storage/` | 运行期数据：`qwen_studio.db`、`input/`、`images/`、`thumbnails/`、`logs/`（不入库） |

## 开发

```bash
# 后端（Python 3.12）
cd backend && python -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn app.main:app --reload --port 8000

# 前端（另一个终端；/api 与 WebSocket 代理到 :8000）
cd frontend && npm install && npm run dev          # http://127.0.0.1:5173
```

## 测试

```bash
cd backend  && .venv/bin/python -m pytest          # API、任务恢复、客户端（使用假 ComfyUI，无需 GPU）
cd frontend && npm test && npm run lint && npm run build
```

## 部署（systemd）

构建前端后，由 FastAPI 一并托管（单进程，访问 `http://127.0.0.1:8000`）。

```bash
sudo deploy/install.sh            # 系统级：开机自启，以当前登录用户运行
deploy/install.sh --user          # 用户级（无需 root）。若要在未登录时也开机自启：sudo loginctl enable-linger $USER
deploy/install.sh --uninstall     # 卸载（加 --user 卸载用户级）；数据不会被删除
deploy/smoke.sh                   # 部署后检查
```

脚本会：创建 `.venv` 并安装依赖、`npm ci && npm run build`、渲染并启用
`qwen-image-studio.service`（主服务）。升级时会自动停用并移除旧版本安装的每日备份定时器。
升级：`git pull && sudo deploy/install.sh && sudo systemctl restart qwen-image-studio`（数据库迁移在启动时自动执行）。

> ComfyUI 需自行启动，服务不依赖它：ComfyUI 离线时界面显示「未连接」，上线后自动恢复。
> 默认只监听 `127.0.0.1`。如需开放到局域网/公网，设置 `QIS_HOST=0.0.0.0`，并务必放在 HTTPS 反向代理之后（登录 Cookie 带 `Secure` 标记，只能经 HTTPS 使用）；
> 登录限流按客户端 IP 计，代理需正确传递真实 IP。

### 用户与公开作品

- 开放注册（用户名 + 密码）。**第一个注册的账号自动成为管理员**，并接管升级前已有的历史记录与设置——因此升级后请先自己注册。
- **升级时，升级前已有的、成功且带结果图的作品会自动成为公开作品**（迁移 `0004`，升级后即对未登录访客可见，包括原图和完整提示词）。
  不想公开的，注册管理员账号后在「创作历史」里逐个「取消公开」；目前没有批量取消。
- 未登录：可以浏览公开作品（原图、结果图、完整提示词和参数），看不到任何其他数据；也可以使用「图片创作」，但作品都会自动变为公开作品、没有私有历史，见下。
- 登录后：只能看到、操作自己的历史、上传和设置；他人的数据一律返回 404。登录永久有效，直到主动退出登录。
- 修改密码：设置页「修改密码」（`POST /api/v1/auth/password`），需要输入当前密码。修改成功后，该账号**在其他设备上的登录会全部退出**，当前设备保持登录。当前密码输错与登录共用失败限流（15 分钟内 8 次）。
- 管理员可把**自己**成功生成的任务发布为公开作品：`PUT /api/v1/admin/generations/{id}/public`，body `{"is_public": true}`（界面：创作历史 → 详情 → 发布为公开作品）。
  删除该任务同时会下架作品。
- 开放注册意味着任何人都能占用你的 GPU：用 `QIS_MAX_ACTIVE_PER_USER` 限制单人排队数，不想开放时设 `QIS_ALLOW_REGISTRATION=false`。
- 暂未提供：找回密码（账号没有邮箱等联系方式，忘记密码只能由管理员直接修改数据库）、管理员禁用/删除用户的接口。

#### 数据保留（24 小时自动删除）

- 已完成（成功、失败、取消）的任务，在**完成 24 小时后**连同提示词、任务记录、生成图片、不再被使用的输入图一起被**永久删除**，不可恢复。每 15 分钟检查一次。设置页有对应的声明。
- **不会被删除的**：排队中/运行中的任务；公开作品（含访客自动公开的）；管理员账号自己的任务；以及**升级前已存在的数据**（迁移 `0006` 记录了策略起点，只有此后创建的任务才受约束）。
- 公开作品被管理员「下架」后就恢复为普通作品，会按上述规则在 24 小时后被删。
- 用 `QIS_RETENTION_HOURS` 调整时长，`0` 表示不自动删除。本项目不再提供备份功能，删除后无法恢复；如果你自行备份了 `backend/storage/`，其中的旧数据不受这个清理影响。

#### 未登录用户的创作

- 访客可以直接使用「图片创作」，次数不限。**访客的所有作品都会自动成为公开作品**：上传的原图、提示词和生成结果在生成成功后即在「公开作品」可见，**访客无私有的创作历史**，也无法自行删除。
  界面会在创作前明确提示并要求勾选同意；想保留私有记录，需要注册登录。
- 访客只能凭任务 id 查看自己刚提交的任务进度（用于显示生成过程），不能列出历史；换浏览器或清除 cookie 后就再也找不回自己的作品，只能在「公开作品」里看到。
- **没有任何内容审核**：这些内容在发布前不会经过人工检查。管理员可在「公开作品」里对任意作品「下架」（保留，仍归访客所有）或「删除」（连同文件一并删除）。请自行评估内容风险；不想开放时设 `QIS_ALLOW_GUEST_CREATION=false`。
- **没有次数限制，防滥用只靠这几项：** 每个访客同时排队的任务数受 `QIS_MAX_ACTIVE_PER_USER` 限制（按浏览器 cookie 计，清 cookie 即可绕过）；上传按 IP 限流（`QIS_GUEST_UPLOADS_PER_HOUR`，默认每小时 8 次）；全站排队上限 `QIS_MAX_ACTIVE_TASKS`。想更严可以调小这些值，或关闭访客创作。
- 反向代理场景下，请确保 uvicorn 能拿到真实客户端 IP（部署脚本已带 `--proxy-headers`，并需代理正确设置 `X-Forwarded-For`），否则所有访客会被当作同一个 IP，共用上传限流。
- 访客在第一个管理员注册之前创作的内容不会被管理员「认领」，仍归访客、仍是公开作品。

#### SEO 与分享预览

搜索爬虫和社交平台的链接预览（微信、Slack、Telegram 等）都不会执行 JavaScript，所以 `<head>` 里的标签由后端按路由生成：标题、描述、canonical、`og:*` 和 `twitter:*`。

- 模板是 `frontend/index.html` 里 `<!--seo:start-->` 与 `<!--seo:end-->` 之间的那一段。**这两个标记必须保留**，去掉后后端就无法替换，分享预览会退回静态默认值（`backend/tests/test_seo.py` 里有测试守着）。
- 首页用默认文案；`/gallery?id=<任务 id>` 会用该作品自己的提示词和结果图作为标题与分享图；`/login`、`/register`、`/history`、`/settings` 标记为 `noindex`。
- 分享图是 `frontend/public/og-cover.png`（1200×630），构建时随 `public/` 一起复制到 `dist/`。
- `/robots.txt` 与 `/sitemap.xml` 由后端动态生成，站点地址取自请求的 Host，所以放在反向代理后也能拿到正确域名（代理需传递 `Host` 与 `X-Forwarded-*`，部署脚本已带 `--proxy-headers`）。sitemap 最多列出 5000 条公开作品。

### 配置

在 `backend/.env` 中覆盖（见 `backend/.env.example`），修改后 `systemctl restart qwen-image-studio`：

| 变量 | 默认 | 说明 |
|---|---|---|
| `QIS_COMFYUI_URL` | `http://127.0.0.1:8188` | ComfyUI 地址 |
| `QIS_HOST` / `QIS_PORT` | `127.0.0.1` / `8000` | 监听地址 |
| `QIS_STORAGE_DIR` | `backend/storage` | 数据库、图片、日志位置 |
| `QIS_MAX_UPLOAD_BYTES` | `20971520` | 上传大小上限（前端校验值需同步修改） |
| `QIS_MAX_ACTIVE_TASKS` | `5` | 同时排队+运行的任务上限，超出返回 429 |
| `QIS_RETENTION_HOURS` | `24` | 已完成的私有任务及图片在完成多久后被永久删除；`0` 关闭 |
| `QIS_ALLOW_GUEST_CREATION` | `true` | 是否允许未登录访客创作（结果自动公开）；`false` 则访客只能浏览公开作品 |
| `QIS_GUEST_UPLOADS_PER_HOUR` | `8` | 同一 IP 每小时可上传的访客图片数 |
| `QIS_MAX_ACTIVE_PER_USER` | `3` | 单个用户同时排队+运行的任务上限 |
| `QIS_ALLOW_REGISTRATION` | `true` | 是否开放注册 |
| `QIS_ORPHAN_UPLOAD_HOURS` | `24` | 未被任何任务使用的上传图片的保留时间 |
| `QIS_LOG_LEVEL` | `INFO` | 日志级别 |

### 日志

- journald：`journalctl -u qwen-image-studio -f`（用户级加 `--user`）
- 文件：`backend/storage/logs/app.log`，单文件 10 MB，保留 5 份轮转

### 异常恢复

- 服务崩溃或被杀：systemd 3 秒后自动重启；`running` 的任务按原 `prompt_id` 继续等待结果（不会重复提交），`queued` 的任务重新入队。
- ComfyUI 短暂不可达：生成中的任务最多等待 90 秒；超过则标记失败，可在界面重试。
- 每 6 小时清理一次：超过保留时间且未被使用的上传图片，以及数据库中没有记录的孤立文件。
