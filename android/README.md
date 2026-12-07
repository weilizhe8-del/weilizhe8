# 课间 · 安卓版

把已签名的 `kejian-1.0.3.apk` 传到自己的安卓手机，在文件管理器里点开安装。已有旧版时直接点更新。首次安装若提示授权，可以给这次使用的文件管理器授予安装权限。首次打开时，在工作台登录页填写原账号邮箱，收取验证码。App、手机浏览器和电脑各自保存登录会话。

打开「课间」进入每日计划，勾选后可在工作台总览确认账号已同步。支持快捷方式的桌面可以长按图标进入月历。App 使用联网工作台，断网时可以重试。JSON 备份导出会提示在系统浏览器中完成。

## 今日复习小组件

长按手机桌面的空白处，在「小组件」或「桌面工具」中找到「课间」的「今日复习」，拖到桌面。添加后打开一次 App，等工作台完成账号同步。桌面会显示当天的复习标题、完成数和上次读取时间，拉高小组件可以多看几项。点一下即可进入每日计划。

小组件使用最近一次打开工作台时读取的计划，能按手机日期切换到缓存范围内的下一天。在电脑上修改进度后，打开手机 App 同步即可更新。移除最后一个小组件会清除这份桌面缓存。

## 构建

### 本机界面预览

先在仓库根目录安装网站依赖，再在 `android` 目录运行 `.\gradlew.bat :app:assemblePreview`。可安装的调试签名包位于 `app/build/outputs/apk/preview/app-preview.apk`，应用名称为「课间预览」，可以与正式版共存。这个版本内置构建时的本地工作台，直接打开即可试用，安排和勾选保存在预览应用内。正式账号同步、日历订阅和云端笔记需要联网正式版。

打包前可在仓库根目录运行 `python scripts/sync-study-notes.py --local-preview --root "本机复习资料目录"`。预览包会内置该目录的期末考点库及总览链接的 Markdown 文档，支持离线阅读、搜索和编辑。笔记更改保存在当前预览应用中。

### 联网正式版

源码使用 Java 和系统 WebView。Windows 上准备 JDK 17、Android SDK Platform 35 和 Build Tools 35.0.0，设置 `JAVA_HOME` 与 `ANDROID_HOME`。在本目录执行：

```powershell
.\gradlew.bat :app:assembleRelease
.\sign-release.ps1 -InputApk .\app\build\outputs\apk\release\app-release-unsigned.apk -OutputApk ..\output\android\kejian-1.0.3.apk -BuildTools "$env:ANDROID_HOME\build-tools\35.0.0"
```

首次建立全新签名时，给第二条命令加上 `-CreateSigningKey`。签名材料保存在 `%LOCALAPPDATA%\Kejian\AndroidSigning\release.dpapi`，由当前 Windows 用户保护。后续在同一用户下保留并复用此文件，在 `app/build.gradle` 中提高 `versionCode` 后即可覆盖安装更新。更新已安装的版本需要原签名。
