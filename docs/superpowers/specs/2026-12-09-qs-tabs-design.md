# Hızlı ayarlar (sağ island): kartlar + şerit + sekmeler

Kullanıcı sağ island (hızlı ayarlar, QS) için yeni bir tasarım istedi. Tarayıcıda 10 taslaktan 1, 4 ve 6'yı,
dört karışımdan **B**'yi seçti: tasarım 4'ün ilk ekranı (iki büyük kart + ikon şeridi + yatay kaydırıcılar)
ve 6'nın sekmeleri (ayrıntılar için).

## Amaç

- Island açılınca günlük her şey tek bakışta: Wi-Fi ve Bluetooth büyük kart, diğer beş düğme tek sırada ikon,
  ses ve parlaklık kaydırıcıları, pil ve sistem düğmeleri.
- Ayrıntılar (ağ listesi, ses çıkışı ve uygulama sesleri, güç ve oturum) sekmelerde, ilk ekranı kalabalıklaştırmadan.

**Kapsam dışı:** kapalı hap (`modules/qs/status.js`), diğer island'lar, düğmelerin arkasındaki servis
mantığı (NetworkManager, BlueZ, rfkill, renk şeması, gece ışığı, bildirimler, PowerProfiles, caffeine).
Bu mantık yerinde kalır, yalnızca görünüm ve yerleşim değişir.

**Olmaması gerekenler:**
- island'ın bugünkünden belirgin şekilde genişlemesi
- bugün yapılabilen bir şeyin yapılamaz olması (ekran görüntüsü, ayarlar, kilit, uyku / yeniden başlat / kapat / çıkış, ağa bağlanma, Bluetooth cihazı bağlama, ses çıkışı seçme, uygulama sesi)
- yalnızca fareyle değil klavyeyle de (Esc) kapanabilen island'ın sekme açıkken takılı kalması
- disable'da geride bir şey bırakması

## Yaklaşımlar

- **B · Kartlar + şerit + sekmeler** (seçilen): ilk ekran tasarım 4, sekmeler ayrıntı için. Günlük düğmelerin
  hepsi ilk ekranda; en kısa ve dengeli.
- A · Kontrol merkezi + sekmeler: dikey kaydırıcılar; gece ışığı, güç modu, uyanık tut ilk ekrandan Sistem
  sekmesine düşüyordu. Seçilmedi.
- C · Kartlar + dikey kaydırıcılar, sekmesiz; D · C + alttaki sekmeler: seçilmedi.

## Görünüm

```
┌──────────────────────────────────────┐
│ [Genel] [ Ağ ] [ Ses ] [Sistem] [Pano]│  ← Pano yalnızca pano geçmişi açıksa
│ ┌──────────────┐ ┌──────────────┐     │
│ │ ᯤ            │ │ ᛒ            │     │  büyük kart: tık = aç/kapat,
│ │ Wi-Fi        │ │ Bluetooth    │     │  alt yazı: ağ adı / cihaz
│ │ Ev ağı       │ │ Kulaklık     │     │
│ └──────────────┘ └──────────────┘     │
│ [◐] [☾] [🔕] [⚡] [☀]                  │  ikon şeridi (5 düğme, adı tooltip'te)
│ 🔊 ━━━━━━━━━━━━━━━──────              │
│ ☀  ━━━━━━━━━━────────────             │  parlaklık yalnızca ayarlanabilir ekran varsa
│ 🔋 80% · prizde        📷 ⚙ 🔒 ⏻      │
└──────────────────────────────────────┘
```

Sekmeler (üstteki çubuk, ilk ekranın da üstünde):

- **Genel:** yukarıdaki ilk ekran. Island her açıldığında Genel'den başlar.
- **Ağ:** bugünkü Wi-Fi sayfası (Wi-Fi anahtarı, bağlı ağ, diğer ağlar) ve Bluetooth sayfası (anahtar, bağlı
  ve eşleşmiş cihazlar) alt alta, tek sayfada.
- **Ses:** bugün ses kaydırıcısının yanındaki okla açılan bölme: çıkış cihazı seçimi (`modules/qs/audio.js`) ve
  uygulama sesleri (`modules/qs/mixer.js`), üstte ana ses kaydırıcısı. Ok ve bölme kalkar.
- **Sistem:**
  - güç modu: Tasarruf / Dengeli / Performans, yan yana üç seçenek
  - uyanık tut: Kapalı / 30 dk / 1 sa / 3 sa / Sürekli (`lib/caffeine.js` `STEPS`)
  - pil: yüzde, durum, dolma ya da bitme süresi (yeni: bugün pili okuyan sysfs'ten, `energy_*`/`power_now` ya da `charge_*`/`current_now`)
  - Uyku / Yeniden başlat / Kapat / Çıkış
- **Pano:** pano geçmişi (`clipboard-history`) açıksa bugünkü pano listesi; kapalıysa sekme yok.

Etkileşim:
- **Büyük kart:** tıklayınca Wi-Fi / Bluetooth açılır ya da kapanır, sağ üstteki › Ağ sekmesini açar.
- **İkon şeridi:** tık bugünkü gibi aç/kapat. Güç modu ve uyanık tut tıkladıkça sırayla değişir (bugünkü gibi);
  ayrıntılı seçim Sistem sekmesinde. Açık olan ikon vurgu rengiyle dolu (bugünkü açık düğme rengi).
- **Pil satırı** Sistem sekmesini açar. Güç ⏻ düğmesi de Sistem sekmesini açar (bugünkü açılır satır kalkar).
- Island kapanınca sekme Genel'e döner.

## Kısıtlar ve kararlar

- **Ayarlar:** `qs-modules` sekmelerin hangi bölümleri içereceğini belirlemeye devam eder, sırayı değil
  (yerleşim sabit). `toggles` kapalıysa kartlar, şerit ve Ağ sekmesi yok; `sliders` kapalıysa kaydırıcılar ve
  Ses sekmesi yok; `system` kapalıysa alt satır ve Sistem sekmesi yok; `clipboard` + `clipboard-history` →
  Pano sekmesi. Yalnızca Genel kalırsa sekme çubuğu gizlenir. Yeni ayar eklenmiyor.
- **Mevcut alt sayfa mekanizması:** Wi-Fi/Bluetooth sayfaları bugün `ctx.focus(module)` ile island'ın tamamını
  alıyor (`lib/island.js` `_focusModule`). Sekmeler aynı mekanizmayı genelleştirerek kullanır: bir sekme,
  ilgili modülün sayfasını gösterir, diğer bölümleri gizler. Sekme çubuğu QS'in sabit bir parçası olur
  (`QS_FIXED`), sekmeler modüllerin bildirdiği sayfalardan oluşur.
- **Bazen görünmeyen düğmeler (kurucu kararı, bugünkü davranış korunur):**
  - Uçak modu yalnızca GNOME gösterdiğinde (`rfkill.showAirplaneMode` ya da açıkken) şeridin 6. ikonu olur.
  - Bugün gizlenen bir düğme (Bluetooth bağdaştırıcısı yok, güç profili servisi yok) yeni yerleşimde de gizlenir.
  - Pil yoksa (masaüstü bilgisayar) pil satırı ve Sistem'deki pil bölümü görünmez.
- **Genişlik:** island bugünkü genişlikte (~370 px) kalır; uzun ağ ya da cihaz adları "…" ile kesilir.
- **Boy:** sekme değişince island aşağı/yukarı yaylı animasyonla yeniden boyutlanır (diğer sayfa geçişleri gibi).
- **Metinler:** `_()` ile; yeni metinler (`General`, `Network`, `Sound`, `System`, `Clipboard`, uyanık tut süreleri,
  pil süresi) Türkçe sözlüğe eklenir (`lib/i18n.js`).
- **Tema:** renkler bugünkü değişkenlerden (vurgu rengi, açık düğme rengi); liquid glass ve temalar etkilenmez.

## Test

- `tests/smoke-body.sh` "qs" bölümü yeni yerleşime göre güncellenir:
  - Genel'deki parçalar var
  - her sekme açılıyor ve doğru içeriği gösteriyor
  - island kapanıp açılınca Genel'e dönüyor
  - island genişliği değişmiyor
  - `qs-modules`'dan bir bölüm çıkarılınca sekmesi kayboluyor
- Birim testi yazılabilecek saf mantık (ör. hangi sekmelerin görüneceği, pil süresi metni) `lib/` altında, `gjs -m` ile test edilir.
- `tests/headless-hover.sh` QS senaryoları geçmeye devam etmeli.
- README görselleri betikle yeniden çekilir (`tests/docs-shots-body.sh`).

## Kurucuya kalanlar

Sekme çubuğunun tam görünümü (taslaktaki hap biçimi), kartların iç boşlukları, ikon boyutları ve animasyon
süreleri taslağa yakın olacak şekilde kurucunun kararı. Kodun modüller arasında nasıl bölüneceği (sekme
çubuğu modülü, modüllerin sayfa bildirme yolu) de kurucunun kararı, yeter ki yukarıdaki davranış ve kısıtlar tutsun.
