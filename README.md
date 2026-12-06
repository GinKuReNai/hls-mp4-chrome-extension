# HLS を MP4 で保存

Chrome のツールバーのポップアップで、現在のタブの HLS を選択して MP4 に保存します。保存サービスは macOS または Windows の WSL で動作します。FFmpeg が配信元から取得しながらディスクへ書き込むため、動画全体をブラウザのメモリに保持せず、10 GB 級の動画も処理できます。映像と音声は再エンコードせずに MP4 に格納します。

## ビルドと初回設定

### macOS

1. ターミナルで Node.js 24 LTS（22・26 系も利用可）と FFmpeg を用意します。Homebrew を使う場合の例です。
   ```sh
   brew install node@24 ffmpeg
   export PATH="$(brew --prefix node@24)/bin:$PATH"
   node --version
   ffmpeg -version
   ```
   新しいターミナルで `node` が見つからない場合は、同じ `export` を実行します。
2. ターミナルでこのリポジトリのフォルダに移動し、`npm run build` を実行します。
3. Chrome で `chrome://extensions` を開き、デベロッパー モードをオンにします。「パッケージ化されていない拡張機能を読み込む」で、リポジトリ内の `dist` フォルダを指定します。更新時は再ビルドして、既存の拡張を再読み込みします。
4. リポジトリのフォルダで `npm start` を実行します。保存先は既定で `~/Downloads/HLS` です。保存先を指定する場合は、たとえば `npm start -- "$HOME/Movies/HLS"` と実行します。
5. 拡張のポップアップで「保存サービスの接続設定」を開き、端末の `Connection key` に表示されたキーを入力します。キーはサービスの再起動ごとに変わります。

### Windows（WSL）

1. WSL の Ubuntu に Node.js 24 LTS（22・26 系も利用可）と FFmpeg を用意します。次のコマンドで確認できます。
   ```sh
   node --version
   ffmpeg -version
   ```
2. WSL で拡張をビルドし、Windows 側にコピーします。`<Windowsユーザー名>` は実際の名前に置き換えます。
   ```sh
   cd ~/dev/hls-mp4-chrome-extension
   npm run build
   chrome_dir="/mnt/c/Users/<Windowsユーザー名>/Downloads/hls-mp4-extension"
   mkdir -p "$chrome_dir"
   cp -r dist/. "$chrome_dir/"
   ```
3. Windows の Chrome で `chrome://extensions` を開きます。初回はデベロッパー モードをオンにし、「パッケージ化されていない拡張機能を読み込む」でコピー先を指定します。更新時は既存の拡張を再読み込みします。拡張をツールバーに固定するとすぐに開けます。
4. WSL で保存サービスを起動します。次の例では Windows のダウンロードフォルダ内に `HLS` フォルダを作り、そこに MP4 を保存します。引数を省略した場合は WSL の `~/Downloads/HLS` に保存します。
   ```sh
   npm start -- "/mnt/c/Users/<Windowsユーザー名>/Downloads/HLS"
   ```
5. 拡張のポップアップに、WSL の端末に表示された接続キーを入力します。このキーはサービスを再起動するたびに変わります。

## 保存する

動画を再生してアイコンに `HLS` が表示されたら、ポップアップでプレイリストを選んで「MP4 を保存」を押します。別の候補やタブでも同じ操作を行うと、最大 3 件まで並行して保存し、それ以降は空きが出るまで待機します。ポップアップを開き直すと進捗や中止ボタンを確認できます。

保存サービスの端末は処理中に開いたままにします。ポップアップを閉じたり動画タブを切り替えたりしても、登録済みの処理は保存サービスで継続します。処理中は保存先の `.mp4.part` に書き込み、完了すると同じフォルダで `.mp4` に確定します。完了したファイルは保存先のフォルダから開けます。

FFmpeg が直接取得できる HLS が対象です。拡張はブラウザの Cookie やサイト専用ヘッダーを渡しません。大きなファイルには、保存先で十分な空き容量と大容量ファイルを扱えるファイルシステムが必要です。

## 動作確認

macOS または WSL の別の端末で、短い HLS 動画を自作して配信します。この手順では `python3` も使います。

```sh
fixture_dir=$(mktemp -d)
cd "$fixture_dir"
ffmpeg -f lavfi -i testsrc2=size=320x180:rate=30 \
  -f lavfi -i sine=frequency=440 -t 6 -c:v libx264 -g 60 \
  -c:a aac -hls_time 2 -hls_playlist_type vod first.m3u8
cp first.m3u8 second.m3u8
cat > index.html <<'HTML'
<!doctype html>
<meta charset="utf-8">
<title>自作 HLS テスト動画</title>
<script>
for (const file of ['first.m3u8', 'second.m3u8']) fetch(file);
</script>
HTML
python3 -m http.server 8765 --bind 127.0.0.1
```

Chrome で `http://127.0.0.1:8765/` を開き、ポップアップの異なる候補から各 1 件を開始します。ポップアップを閉じて開き直し、両方が一覧にあることを確認します。保存済みになったら保存先で 2 つの MP4 を開き、映像と音声を確認します。

Windows の Chrome が保存サービスに接続できない場合は、Windows PowerShell で `Test-NetConnection 127.0.0.1 -Port 18765` を実行すると、WSL の localhost 転送まで確認できます。

参考 [WSL のネットワーク](https://learn.microsoft.com/ja-jp/windows/wsl/networking)

## 開発時の検証

```sh
npm test
npm run build
```

自動テストは Node.js 標準のテストランナーを使用します。HTTP リクエストと FFmpeg の子プロセスを差し替えて、認証、並行処理、中止、一時ファイルの削除、10 GiB のスパースファイルの確定を検証します。Chrome と実際の FFmpeg の組み合わせは、上記の HLS テスト素材で確認できます。
