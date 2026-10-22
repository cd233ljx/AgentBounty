# 本地 Google 字体

界面使用 Google Sans，中文回退为 Noto Sans SC；代码使用 Google Sans Code。
字体来自 Google Fonts 官方 CSS API，保留官方 WOFF2 文件与 Unicode 分片，未修改字体内容。
所有字体请求由本站提供；中文只按页面实际字符加载对应分片。

上游项目与许可：

- [Google Sans](https://github.com/googlefonts/googlesans)，`googlesans-OFL.txt`
- [Noto Sans SC](https://github.com/google/fonts/tree/main/ofl/notosanssc)，`notosanssc-OFL.txt`
- [Google Sans Code](https://github.com/googlefonts/googlesans-code)，`googlesanscode-OFL.txt`

三者均采用 SIL Open Font License 1.1。完整下载地址、大小与 SHA-256 见 `sources.json`。
`frontend/src/fonts/google-fonts.css` 保留 Google 返回的字重与 Unicode 范围，仅将字体 URL 替换为本站路径。
