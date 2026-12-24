# Damla — CLAUDE.md

GNOME Shell 50 eklentisi (`damla@10sinan.github.io`). Üst paneldeki saat, Etkinlikler ve Hızlı Ayarlar
yerine üzerine gelince açılan üç hap koyar: sol (sistem/grafikler), orta (saat, müzik, takvim, bildirimler,
Claude Code kullanımı), sağ (hızlı ayarlar). İsteğe bağlı liquid glass görünümü var.

Teknoloji: GJS (ES modülleri), Clutter / St / Shell / Meta, GSettings. Yan araçlar Python 3:
`tools/damla-config` (terminal ayar arayüzü), `tools/damla-claude-hook` (Claude Code hook → D-Bus).
npm, build adımı ve lint ayarı yok. CI: `.github/workflows/tests.yml` her PR'da `tests/ci.sh`'i Fedora 44 container'ında çalıştırır (headless testler CI'da yok).

## Komutlar

```bash
./install.sh                         # şemayı derler; eklentiyi ve araçları ~/.local altına SYMLINK'ler
tests/ci.sh                          # hızlı testlerin hepsi (şema + gjs + Python), CI'ın çalıştırdığı
glib-compile-schemas --strict --dry-run damla@10sinan.github.io/schemas   # şema kontrolü
for t in tests/*.test.js; do gjs -m $t; done                # birim testleri (saf mantık, lib/*.js)
python3 tests/diconfig.test.py; python3 tests/claudehook.test.py; python3 tests/claudepermission.test.py
XDG_CONFIG_HOME=$(mktemp -d) dbus-run-session -- python3 -I tests/tui.test.py
tests/headless-smoke.sh 3 [ekran-görüntüsü-klasörü]          # headless gnome-shell, tam smoke
BODY=tests/glass-body.sh tests/headless-smoke.sh 2           # liquid glass
BODY=tests/qs-grow-body.sh tests/headless-smoke.sh 1          # QS sayfalarının karttan büyümesi (~1 dk)
EXTRA_EXT=blur-my-shell@aunetx BODY=tests/bms-body.sh tests/headless-smoke.sh 1 <klasör>
BODY=tests/docs-shots-body.sh tests/headless-smoke.sh 1 /tmp/shots && tools/docs-gif.sh /tmp/shots   # README görselleri
journalctl -b -o cat /usr/bin/gnome-shell | grep -E "damla|JS ERROR"                      # gerçek oturum logu
```

- Headless testleri **tek tek** çalıştır: hepsi `di-wl-test` soketini kullanır. Öldürülen bir çalıştırma
  `/run/user/$UID/di-wl-test` soketini/kilidini bırakabilir; bir sonraki çalıştırmayı bu engeller.
- `headless-smoke.sh` başarısızlıkta **0 dışında çıkmaz**: değerleri `(expect …)` ile yazar, çıktıyı oku.
  `== themes` bölümündeki `TypeError … get_style().match(...) is null` eskiden beri var.
- Headless'ta Blur my Shell blur'u çalışmaz (yazılım GL); BMS testi yalnızca panelin değişmediğini görür.
- Gerçek fare için `Clutter` sanal işaretçi kullanılabilir; önce karşılama penceresini kapat ve overview'u
  gizle (işaretçi sol üst sıcak köşeden başlar). Örnek: `tests/smoke-body.sh` "real pointer".

## Mimari

- `extension.js`: GSettings'ten island'ları kurar; **her ayar değişikliğinde hepsini yeniden kurar**.
  İstisnalar: `INTERNAL_KEYS` (eklentinin kendi yazdıkları) ve `GLASS_LIVE_KEYS` (cam görünümü, canlı uygulanır).
- `lib/island.js`: bir island'ın tamamı (hap, açılma/kapanma yayları, hover, pin/modal grab, cam karışımı).
- `lib/glass.js`: liquid glass; `window_group` (overview'da `overviewGroup`) ve `Main.panel` klonu → GLSL shader.
- `modules/base.js`: modül sözleşmesi (`init`, `buildCompact`, `buildExpanded`, `tick`, `ctx`).
  `modules/index.js`: modül kayıtları; hangi modülün nerede olduğu ayardan gelir.
- `lib/settings.js`: `readConfig()` ayarların düz kopyası (`ctx.config`). `lib/disposer.js`: disable'da geri alınacaklar.
- `lib/*.js` içindeki saf mantık (claudeUsage, claudeAgents, spring, i18n …) Shell'siz `gjs -m` ile test edilir.

## Kurallar ve kalıplar

- Yeni ayar = şema XML + `lib/settings.js` + `prefs.js` + `tools/damla-config` (+ prefs metni için `lib/i18n.js`).
- Arayüz metni `_()` / `_f()` ile (`lib/i18n.js`, Türkçe sözlük aynı dosyada, varsayılan dil `tr`).
  Kod ve yorumlar İngilizce; README, `docs/GUIDE.md`, CHANGELOG Türkçe.
- CHANGELOG'da "Yayımlanmamış" altına madde, sonunda `Kontrol:` ile hangi testin doğruladığı.
- St.Label'a `natural_width: 0` verirsen `min_width: 0` da ver (yoksa Clutter çöker). Uzun metin island'ı
  genişletmemeli; island yalnızca aşağı uzar.
- GLib kaynak kimliği sıfırlanınca `0` olur: `??=` ile yeniden kurma, `if (!id)` kullan.

## Dikkat

- Gerçek oturum **ana kopyayı** çalıştırır (symlink). Worktree'deki değişiklik oraya aktarılmadan görünmez;
  kod değişikliği Wayland'da ancak çıkış yapıp tekrar girince yüklenir (ayarlar anında uygulanır).
- `lib/claudeRealQuota.js`: belgelenmemiş Anthropic adresi, `~/.claude/.credentials.json` yalnızca okunur;
  hata durumunda özellik kendini kapatır. Bu davranışı bozma.
- `tools/damla-claude-hook` sırları kalıpla maskeler; maskelemeyi zayıflatma. `~/.claude/settings.json`'a
  yalnızca `damla-config claude-hooks install/remove` yazar.
- `docs/img` görsellerini elle çekme: betik ağ adlarını ve gerçek Claude oturumlarını gizler (bir kez gerçek
  Wi-Fi adı GitHub'a sızdı).
- `gschemas.compiled` git'e girmez.

## Çalışma kuralları

- Türkçe, kısa ve eleştirel ol.
- Belirsizse sor; büyük işlerde önce plan sun.
- En basit çözümü uygula, istenmeyen değişiklik yapma.
- Değişiklikten sonra test et; çalıştırmadığın şeye "çalışıyor" deme (gerçek oturumda denenmediyse söyle).
- Silme, migration, deploy, commit ve push öncesi onay al.
- Gizli anahtarları koda yazma.
