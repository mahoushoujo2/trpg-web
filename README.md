# 魔女审判跑团

第一版包含网页车卡、开团锁卡、两间测试房、房间聊天、玩家和 KP 私聊、基础侦查检定及全团背景音乐。两间房用按钮呈现，后续可以接到地图上的房间热区。

## 在 Supabase 上初始化

1. 在你的 Supabase 项目打开 **SQL Editor → New query**，运行 [supabase/setup.sql](supabase/setup.sql) 的全部内容。也可以在已设置好房间的项目上重新运行这份脚本。
2. 在 Supabase Auth 中启用 **Anonymous sign-ins**。玩家首次保存角色卡时，网页会为当前浏览器建立身份。同一个浏览器再次访问同一网址会自动加载角色。 [Supabase 匿名登录设置](https://supabase.com/docs/guides/auth/auth-anonymous)

## 首次授权 KP

用你平时跑团的浏览器打开网站，并在首页网址后加 `?setup=kp`。点击 **KP 授权 → 复制授权命令**，在同一个 Supabase 项目的 **SQL Editor → New query** 粘贴并运行。完成后用原来的浏览器打开普通主页，它会自动以 KP 身份进入，无需角色卡。

数据库只允许一个 KP。需要换浏览器时，先在 **Table Editor → players** 把旧记录的 `is_kp` 改成 `false`，再用新浏览器完成授权。

## 角色卡

玩家在首页点 **创建角色卡**，填写后点 **保存角色卡**。在团内可以从右上角重新打开角色卡。四项属性按魔裁团角色卡 3.0 的规则分配，网页会显示剩余点数。`.ra 侦查` 使用观察值，检定阈值最高为 100。

KP 点 **开团** 后，已保存的角色卡会变成只读。晚加入的玩家仍可首次保存，提交后也会锁定。旧角色卡仍可打开，卡片内容只对本人可读。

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

用浏览器打开终端给出的地址，点 **创建角色卡**。测试不同角色时，可以用不同的浏览器配置或无痕窗口。

## 联机验收

- 玩家在开团前保存角色卡并再次修改。KP 确认开团后，玩家已经打开的角色卡会切换为只读，服务器也会拒绝再次保存。
- 甲在书房发一句话。KP 在书房能实时收到，乙在走廊收不到。乙进入书房后，只收到进门后的消息。页面加载和重连会读取当前账号最近的 200 条收件记录。
- 乙点 KP 的名字发私聊，消息只到乙和 KP。两个聊天对象的输入草稿独立保存。
- 任一玩家输入 `.ra 侦查`，后端掷 `1d100` 并比较侦查值，结果按当前房间或私聊的可见范围发送。
- KP 输入可直接播放的 HTTPS 音频链接，例如自己的 MP3 资源。玩家点「开启音乐」后跟随 KP 的换歌和停止操作。

`npm.cmd test` 在本地 PostgreSQL 测试环境验证权限。

## 自动发布到 GitHub Pages

首次设置时，在目标仓库的 **Settings → Pages** 选择 **GitHub Actions** 作为 Source。然后进 **Settings → Secrets and variables → Actions → Variables**，从本地 `.env.local` 复制 `VITE_SUPABASE_URL` 和 `VITE_SUPABASE_PUBLISHABLE_KEY` 两项到同名的仓库变量。 [GitHub Pages 发布说明](https://docs.github.com/zh/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) · [仓库变量说明](https://docs.github.com/zh/actions/how-tos/write-workflows/choose-what-workflows-do/use-variables)

把项目源码及 [发布配置](.github/workflows/pages.yml) 提交到 GitHub。已有仓库时，应先接上远程 `main` 的历史，再推送本地提交。日常改动提交并推送到 `main` 后，GitHub Actions 会运行测试、构建 `dist`，并把构建产物发布到 Pages。查看 **Actions → Publish to GitHub Pages** 确认部署结果，发布成功后可在 **Settings → Pages** 打开网站。
