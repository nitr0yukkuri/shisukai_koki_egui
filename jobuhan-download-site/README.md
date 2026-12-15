# じょぶはん Windows版ダウンロードサイト

Figmaの画面をもとにした静的サイトです。公開版の機能と最新バージョンは、GitHub Releasesをもとに案内します。

## ローカルで確認

Node.js 18 以降を使い、このフォルダーで次を実行します。

```sh
npm run dev
```

ブラウザーで http://127.0.0.1:4173 を開きます。追加パッケージは不要です。

## GitHub Pagesへの公開

`.github/workflows/deploy-jobuhan-download-site.yml` が `main` ブランチへの変更を検知し、`jobuhan-download-site` をGitHub Pagesへデプロイします。初回公開前に、リポジトリの **Settings → Pages → Build and deployment → Source** を **GitHub Actions** に設定してください。

設定後、`main` へのマージまたは手動実行で公開できます。公開URLは https://nitr0yukkuri.github.io/shisukai_koki_egui/ です。

## インストーラーのビルドと公開

`package.json` のバージョンを更新して `main` にマージしたあと、一致する `vX.Y.Z` タグを push すると `.github/workflows/release.yml` が次を自動実行します。

1. タグの形式、バージョン一致、`main` へのマージ済みかを確認
2. lint・テストを実行
3. Windows x64 の `Jobuhan-Setup.exe` と SHA-256 チェックサムをビルド
4. GitHub Releaseを公開

Releaseワークフローが成功すると、Pagesのデプロイも自動で走ります。デプロイ時に最新の公開Releaseとインストーラーの存在を確認し、バージョン・公開日を `release.json` に生成します。LPのダウンロードボタンはGitHub Releasesの `latest` URLを使うため、`.exe` をサイトのソースへコピーしたり、`index.html` のバージョンや日付を手動更新したりする必要はありません。

現在公開中の `.exe` とSHA-256は[GitHub Releases](https://github.com/nitr0yukkuri/shisukai_koki_egui/releases)で確認できます。

## 主なファイル

- `index.html` — ページ構造と日本語コピー
- `styles.css` — 配色、レスポンシブレイアウト、アニメーション
- `main.js` — フェードイン、モバイルメニュー、FAQ
- `assets/` — Figmaから取得したSVG素材
- `.github/workflows/deploy-jobuhan-download-site.yml` — GitHub Pagesへのデプロイ
