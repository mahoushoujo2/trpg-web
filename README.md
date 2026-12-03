# 秘密跑团

第一版包含两间测试房、房间聊天、玩家和 KP 私聊、基础侦查检定及全团背景音乐。两间房用按钮呈现，后续可以接到地图上的房间热区。

## 在 Supabase 上初始化

1. 在你的 Supabase 项目打开 **SQL Editor → New query**，粘贴并运行 [supabase/setup.sql](supabase/setup.sql) 的全部内容。结果应包含「书房」和「走廊」。这段脚本也适用于已经建好这两间房的数据库。
2. 在 **Authentication → Users → Add user → Create new user** 创建三个账号，使用下表的占位邮箱。勾选 **Auto Confirm User**，给每个账号设置不同的初始密码，再把编号和密码私下发给对应玩家。

   | 网页登录编号 | Supabase 占位邮箱 | 角色 |
   | --- | --- | --- |
   | 01 | kp@example.com | KP |
   | 02 | player-a@example.com | 玩家甲 |
   | 03 | player-b@example.com | 玩家乙 |

3. 在 **SQL Editor** 运行下面的 SQL。已按上表创建账号时，可直接粘贴执行。例子里 KP 和玩家甲在书房，玩家乙在走廊。

   ```sql
   insert into public.players (user_id, name, is_kp, room_id)
   select u.id, p.name, p.is_kp, p.room_id
   from auth.users as u
   join (values
     ('kp@example.com', '主持人', true, 'study'),
     ('player-a@example.com', '玩家甲', false, 'study'),
     ('player-b@example.com', '玩家乙', false, 'hall')
   ) as p(email, name, is_kp, room_id) on lower(u.email) = lower(p.email)
   on conflict (user_id) do nothing
   returning user_id, name, is_kp, room_id;
   ```

   新账号首次登记时应返回三行。侦查技能默认 50，KP 可以在后台通过 `public.players.spot_hidden` 调整。

## 本地运行

从 Supabase 项目顶部的 **Connect** 取得 **Project URL** 和 **Publishable key**。在项目目录执行：

```powershell
npm.cmd ci
if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
```

用编辑器打开 `.env.local`，填入刚才的两项。这个网页使用 publishable key，数据库密码和 secret key 留在自己的管理环境中。保存后执行：

```powershell
npm.cmd run dev
```

浏览器打开终端给出的地址，输入玩家编号和对应密码。编号的前导零可省略，例如 `02` 和 `2` 都指同一个账号。可以用三个浏览器标签页登录不同账号，登录状态按标签页保存。

从 `04` 起，占位邮箱按 `player-04@example.com`、`player-05@example.com` 的格式创建。创建账号后，用同样的登记 SQL 给它分配角色和初始房间，共用密码会让知道别人编号的玩家能登录对方账号。

## 联机验收

- 甲在书房发一句话。KP 在书房能实时收到，乙在走廊收不到。乙进入书房后，只收到进门后的消息。页面加载和重连会读取当前账号最近的 200 条收件记录。
- 乙点 KP 的名字发私聊，消息只到乙和 KP。两个聊天对象的输入草稿独立保存。
- 任一玩家输入 `.ra 侦查`，后端掷 `1d100` 并比较侦查值，结果按当前房间或私聊的可见范围发送。
- KP 输入可直接播放的 HTTPS 音频链接，例如自己的 MP3 资源。玩家点「开启音乐」后跟随 KP 的换歌和停止操作。

`npm.cmd test` 在本地 PostgreSQL 测试环境验证权限。

## 自动发布到 GitHub Pages

首次设置时，在目标仓库的 **Settings → Pages** 选择 **GitHub Actions** 作为 Source。然后进 **Settings → Secrets and variables → Actions → Variables**，从本地 `.env.local` 复制 `VITE_SUPABASE_URL` 和 `VITE_SUPABASE_PUBLISHABLE_KEY` 两项到同名的仓库变量。 [GitHub Pages 发布说明](https://docs.github.com/zh/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) · [仓库变量说明](https://docs.github.com/zh/actions/how-tos/write-workflows/choose-what-workflows-do/use-variables)

把项目源码及 [发布配置](.github/workflows/pages.yml) 提交到 GitHub。已有仓库时，应先接上远程 `main` 的历史，再推送本地提交。日常改动提交并推送到 `main` 后，GitHub Actions 会运行测试、构建 `dist`，并把构建产物发布到 Pages。查看 **Actions → Publish to GitHub Pages** 确认部署结果，发布成功后可在 **Settings → Pages** 打开网站。
