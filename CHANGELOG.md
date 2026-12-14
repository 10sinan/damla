# Değişiklik günlüğü

Biçim [Keep a Changelog](https://keepachangelog.com/) tarzındadır.

## Yayımlanmamış

### Değişenler

- **Hızlı ayarlar (sağ island) kutulu düzende (bento), sekmeler kalktı:** Wi-Fi ve Bluetooth geniş kartlar (karta tıklamak aç/kapa, **›** Ağ sayfası), ses ve parlaklık iki uzun dolgulu kutu (kutuda sürükle ya da tekerleği çevir; sesin **›** düğmesi Ses sayfası), Karanlık, Gece ışığı, Rahatsız etme, Güç modu, Uyanık tut ve gerektiğinde Uçak modu kare kutular (üzerine gelince adı görünür), yeşil pil kutusu (yüzde ve dolmasına ya da bitmesine kalan süre) ve ekran görüntüsü / ayarlar / kilit / ⏻. Pil ve ⏻ Sistem sayfasını açar: güç modu (üç seçenek yan yana), uyanık tut süresi (Kapalı / 30 dk / 1 sa / 3 sa / Sürekli), pil ve Uyku / Yeniden başlat / Kapat / Oturumu kapat. Pano geçmişi açıksa Pano kutusu Pano sayfasını açar. Wi-Fi ve Bluetooth sayfaları Ağ sayfasında birleşti; ses çıkışı ve uygulama sesleri Ses sayfasında. Açılan sayfa kutuların yerini alır, **‹ Geri** kutulara döner; island her açıldığında kutularla başlar. Olmayan bir kutunun (pil, parlaklık, Bluetooth) yerini diğerleri doldurur. Genişlik değişmedi. `qs-modules` hangi kutuların ve sayfaların olacağını belirliyor, sıralarını değil. Yeni ayar yok. Kontrol: `tests/bento.test.js` (sağ island yerleşimi, masaüstü), `tests/qstabs.test.js` (sayfa başlıkları, pil süresi, güç modu sırası, uyanık tut adımı, sayfa kaydı), `tests/headless-smoke.sh` "QS panel" / "QS pages" / "per-app volume" / "clipboard history" (kutuların yeri, sekme çubuğunun olmaması, ses kutusunun dolgusu, sahte hedefle sürükleme, kutulardan açılan sayfalar, geri düğmesi, ağ cihazı yokken yerleşim, yeniden açılınca kutular), `tests/headless-hover.sh`. Gerçek oturumda henüz denenmedi; headless'ta uyanık tut gerçekten başlatılamıyor (SessionManager yok), güç modu tıklanmıyor ve ses kutusu gerçek sesle sürüklenmiyor.
- **Orta island kutulu düzende (bento):** solda saat sütunu (saat, gün, tarih); sağda müzik satırı (kapak, başlık, ⏮ ⏯ ⏭; müzik yoksa gizli), bu haftanın günleri (bugün işaretli) ve son bildirim (+N ile kalan sayısı); altta tüm genişlikte turuncu Claude şeridi (token · ajanlar · sıfırlanma saati). Müzik satırı, hafta ve bildirim kutusuna tıklayınca sağ sütunda büyük müzik kartı, ay takvimi ya da bildirim listesi açılır; **‹ Geri** ya da island'ın kapanması kutulara döndürür. Claude şeridinin üzerinde biraz durunca şerit yumuşakça daralıp yukarı uzayarak sağ sütunun tamamını kaplayan Claude kartına dönüşür, rengi kartın rengine geçer; saat sütunu aynı anda aşağı uzar ve saat ortalanır. Geri düğmesi yoktur, fare island'ın bu kısmından çıkınca kapanır. Tıklamayla açılan sayfalarda da saat sütunu aşağı uzar. Üstteki büyük saat satırı kalktı. Hafta şeridinde etkinlik noktası yok (takvimde etkinlik verisi yok). Kontrol: `tests/bento.test.js` (orta island yerleşimi, müzik yokken), `tests/headless-smoke.sh` "centre panel" / "music" / "search" (kutuların yeri, saat sütununun genişliği, hafta, son bildirim, sayfaların açılıp kapanması, Claude şeridiyle açılan kart (şeridin karta dönüşmesi ve geri dönmesi, saatin ortalanması, Geri yok), sayfanın açılış animasyonu, gerçek işaretçiyle şerit → kart → dışarı, arama açıkken kutuların gizlenmesi). Gerçek oturumda henüz denenmedi.
- **Sol island kutulu düzende (bento):** CPU, son bir dakikanın grafiğiyle iki satır boyunca büyük bir kutu; yanında RAM, sıcaklık, ağ (indirme grafiğiyle) ve GPU küçük kutular; altında en çok CPU / bellek kullananlar geniş bir kutu, pil yeşil bir kutu, disk; en altta tüm genişlikte masaüstleri ve pencereleri. Ayrı grafik bölümü kalktı: CPU ve ağ grafikleri kendi kutularında, RAM çubukla. GPU ya da pil yoksa kalan kutular boşluk bırakmadan yukarı kayar. Island'ın genişliği sabit (620 px kutu alanı), yalnızca aşağı uzar. `stats-modules` hangi kutuların görüneceğini belirliyor, sıralarını değil; `graph` artık ayrı kutu değil. Kontrol: `tests/bento.test.js` (yerleşim, eksik kutu, boş satır), `tests/headless-smoke.sh` "statistics island" (kutuların yeri ve boyu, eski satırların boş olması, CPU grafiği, sabit genişlik, süreç değerlerinin kesilmemesi, GPU/pil yokken yerleşim). Gerçek oturumda henüz denenmedi.

## 0.4.0 - 2026-12-09

### Değişenler

- **Ad değişti: Dynamic Island → Damla.** "Dynamic Island" Apple'ın bir özelliğinin adı. Eklenti kimliği artık `damla@10sinan.github.io`, ayar şeması `org.gnome.shell.extensions.damla`, D-Bus yolu `/org/gnome/Shell/Extensions/Damla`, araçlar `damla-config` ve `damla-claude-hook`. GitHub deposu da `10sinan/damla` oldu (eski adres yönlendiriyor). GNOME bunu yeni bir eklenti olarak görür. **Güncelleyenler için:** `./install.sh` eski eklenti ve araç bağlantılarını kaldırır, eski ayarları (yeni yerde ayar yoksa) Damla'ya kopyalar ve `~/.claude/settings.json`'daki eski `di-claude-hook` kayıtlarını `damla-config claude-hooks migrate` ile yenileriyle değiştirir (eski kayıt yoksa dosyaya dokunmaz). Sonra oturumu kapatıp aç ve `gnome-extensions enable damla@10sinan.github.io` çalıştır. Kod içindeki `di-` önekleri (CSS sınıfları vb.) değişmedi. Kontrol: `tests/diconfig.test.py` (migrate: eski kayıtlar gider, başkasının hook'u ve dosya izinleri kalır, eski kayıt yoksa dosya değişmez; remove eski kayıtları da siler), `install.sh` geçici bir ev dizininde eski kurulumla (bağlantılar, ayarlar, hook; ikinci çalıştırma tekrar eklemez), `tests/headless-smoke.sh`, `tests/headless-hover.sh`, `tests/headless-quota-failure.sh`.

## 0.3.0 - 2026-12-09

### Değişenler

- **Müzik kartı yeni görünümde:** kartın zemini artık kapağın bulanık, biraz koyulaştırılmış hali; kapak kartın sol kenarını üstten alta kaplıyor ve sağa doğru zemine eriyor. Açık renkli kapaklarda zemin yazı okunacak kadar koyulaştırılıyor. Oynat düğmesi renkli daire yerine sade beyaz ikon, ilerleme çizgisi beyaz. Çalarken kapağın nabız gibi atması, ışık halkası ve akan renk katmanları kalktı. Zemin ve kapak şarkı başına bir kez hesaplanıyor (`lib/poster.js`), çalarken ek yük yok. Kartın boyu (160 px) ve island'ın genişliği değişmedi. Kapak yoksa düz zemin üstünde müzik simgesi. README görselleri yenilendi. Kontrol: `tests/poster.test.js` (açık renkli kapak ve görünen şeridin parlaklığı dahil), `tests/smoke-body.sh` "music" (kart boyu, zeminin boyu, kapağın yeri ve arkasında kare olmaması, kapaksız şarkı; beyaz kapak yalnızca ekran görüntüsüyle).

## 0.2.0 - 2026-12-08

### Değişenler

- **Deneysel: liquid glass yeniden yazıldı** (varsayılan kapalı): açık island artık "kenarına çizgi çekilmiş bulanık panel" değil, kenarında arkasını büken bir cam. Pencerelerin, duvar kağıdının ve panelin canlı kopyası bir shader'dan geçiyor: kenarda kırılma, hafif renk ayrışması, yönlü ışık parlaması, kenar yumuşatmalı yuvarlak köşe (`lib/glass.js`). Eski "köşelerde birkaç piksel taşan bulanıklık" sınırı da kalktı. `liquid-glass-blur` artık **Buzlu cam**: aynı camın içinden görüneni bulanıklaştırır. Kapalı island'ın görünümü değişmedi. Kontrol: `tests/glass-body.sh` "expanded".
- **Liquid glass ayarları:** kırılma, kenar genişliği, ton, parlama, renk ayrışması ve bulanıklık miktarı ayarlanabiliyor (`liquid-glass-refraction`, `-rim`, `-tint`, `-highlight`, `-dispersion`, `-blur-radius`). Hepsi anında uygulanıyor, island yeniden kurulmuyor. Ayarlar → Genel → *Liquid glass* grubunda hazır ayarlar (Berrak / Buzlu / Güçlü / Sade) ve island'ı açık tutan **Önizle** anahtarı var. `di-config`'te de var. `glass-strength` Ayarlar'da artık "Klasik cam gücü" ve yalnızca liquid glass kapalıyken etkin. Kontrol: `tests/glass-body.sh` "changed", "frost on", "preview on".

- **Claude ajan paneli sadeleşti:** kartın üstüne gelince açılan listede her ajan artık tek satır: durum noktası, proje, ne yaptığı, süre. Ham komut, Claude'un son cümlesi ve son isteğin metni gösterilmiyor; komutlarda yalnızca program (`Bash · npm`), dosya araçlarında yalnızca dosya adı. Uzun bir komut artık island'ı genişletmiyor (610 → 688 px oluyordu), panel yalnızca aşağı uzuyor. Kontrol: `tests/smoke-body.sh` "one line per agent", `tests/claudeagents.test.js` `commandProgram` / `shortActivity`.

- **Claude kartında oturum tahmini:** kartın üstüne gelince açılan panelin başında artık üç satır var: oturumun saatleri ve mesaj sayısı, son 15 dakikadaki hız (dakikada token) ve bu hızla limitin ne zaman biteceği. Limit sıfırlanmadan önce dolacaksa saati kırmızı görünür, dolmayacaksa sıfırlanmaya kadar limitin ne kadarının kullanılacağı yazar. Limit `claude-token-limit`'ten ya da gerçek kotadan gelir; limit yoksa yalnızca toplam tahmin edilir. Panel island'ı yine genişletmiyor, yalnızca aşağı uzuyor. Kontrol: `tests/claudeusage.test.js` `paceOf` / `outlook`, `tests/smoke-body.sh` "outlook lines".

- **README kısaldı:** kısa bir tanıtım, üç island'ın sırayla açıldığı bir demo GIF'i, üçünün aynı anda açık olduğu geniş bir görsel, vitrin bölümleri (müzik, Claude Code, liquid glass ve temalar) ve en altta kurulum. Ayrıntılı anlatım silinmedi, `docs/GUIDE.md`'ye taşındı.

- **Gizlilik açıklamaları düzeltildi:** README ve kılavuz "hiçbir veri bilgisayarından çıkmaz" diyordu, oysa müzik kapağı varsayılan olarak oynatıcının verdiği `https` adresinden indiriliyor. Artık: telemetri yok, varsayılan ayarlarda ağa yalnızca kapak indirmesi çıkıyor, Claude gerçek kotası isteğe bağlı. Rozet "telemetri: yok" oldu; kılavuzdaki tabloda kapak sunucusunun neyi gördüğü ve kapağın nasıl kapatılacağı yazıyor.
- **SECURITY.md eklendi:** desteklenen sürüm, özel güvenlik bildirimi ve hassas alanlar (giriş anahtarını okuyan kod, D-Bus köprüsü, hook'ta en iyi çaba maskeleme, kapak indirme). README ve kılavuz ona bağlanıyor.
- **Smoke testi artık başarısız olabiliyor:** `tests/headless-smoke.sh` eskiden her durumda 0 ile çıkıyordu. Artık başarısız kontrollerde, test içinde fırlayan JS istisnalarında, `shell.log`'daki `JS ERROR` / `CRITICAL` satırlarında ve gnome-shell çökünce 1 ile çıkıyor; oturumdaki başka programların bilinen gürültüsü yorumlu bir izin listesinde. Tema kontrolü düzeldi: gövde rengini `rgba()` biçiminde de okuyor (eskiden her temada TypeError veriyordu ve rengi hiç kontrol etmiyordu).
- **Liquid glass deneysel olarak işaretlendi** (README): varsayılan kapalı, şimdilik tek bir gerçek oturumda denendi.

### Düzeltmeler

- **Overview'da liquid glass:** island overview açıkken açılınca cam ve buzlu cam artık çalışıyor. Overview'da GNOME pencereleri gizlediği için cam kapalı tutuluyordu; artık o sırada overview'un kendisini (çalışma alanları, dock, arama) kopyalıyor. Kontrol: `tests/glass-body.sh` "overview".
- **Claude ajan paneli yalnızca ilk seferde açılıyordu:** kartın üstüne ikinci kez gelince panel açılmıyordu. Bekleme zamanlayıcısının kimliği çalıştıktan sonra 0'a dönüyor, `??=` ise 0'ı boş saymadığı için zamanlayıcı bir daha kurulmuyordu. Kontrol: `tests/smoke-body.sh` "real pointer" (gerçek fareyle iki kez üstüne gelme).
- **Blur my Shell:** liquid glass açıkken island açılınca panelin dinamik blur'u bozuluyordu. Cam artık `panelBox`'ı değil yalnızca `Main.panel`'i kopyalıyor, böylece Blur my Shell'in panel efekti ikinci kez çizilmiyor. `tests/headless-smoke.sh` başka bir kurulu eklentiyi sandbox'a bağlamak için `EXTRA_EXT` aldı; Kontrol: `tests/bms-body.sh` (panel island açılınca değişmiyor; headless'ta Blur my Shell'in blur'u çalışmadığı için yalnızca bu).
- **Açılırken hap yana sıçramıyor:** island yeniden kurulduktan sonraki ilk açılışta içerik açılış sırasında ölçülüyor ve hit kutusu yeniden konumlanıyordu; o karede hap eski kutuya göre çizildiği için bir anlığına ~140 px sola kayıyordu. Artık aynı karede yerine konuyor. Kontrol: `tests/glass-body.sh` "never jumps sideways".
- **Liquid glass açılıp kapanırken hap "pıt" diye renk değiştirmiyor:** kapalı hapın CSS görünümünden cama tek karede geçiliyordu; panel hizasındaki cam, panelin altındaki duvar kağıdını hapın alt kenarına büktüğü için hap bir anlığına renkli bir şeritle parlıyordu. Artık ikisi hapın boyuna göre kare kare karışıyor (`GLASS_BLEND_PX`, 40 px). Karışım hareket bittikten sonra da hapın boyunu izliyor: ses göstergesi gibi kapalı haptan biraz uzun ince bir etkinlik CSS'te kalıyor, ince bir cam şeridine aniden geçip panelin alt kenarını içine bükmüyor. Kontrol: `tests/glass-body.sh` "thin activity".
- **Panel içinde tıklama "yeniden yükleme" gibi görünmüyor:** QS'te bir çekmece ya da alt sayfa açmak gibi içeriğin boyutunu değiştiren bir tıklamada island yeniden ölçülürken açılış bulanıklığını (`morph-blur`) baştan oynatıyor, tüm içerik bulanıklaşıp yeniden netleşiyordu. Artık yalnızca boyut yayla değişiyor; bulanıklık sadece gerçek açılış ve kapanışta. Kontrol: `tests/smoke-body.sh` "a click that resizes the open panel".
- **Hover:** kapanmakta olan island'ın küçülen menü alanına imleçle geri girmek onu artık yeniden açmıyor; kapanırken yalnızca hap alanına yeni bir giriş açar (sol, orta ve sağ island). Kontrol: `tests/headless-hover.sh` E/F/G.

## 0.1.0 - 2026-11-25

### Eklenenler

- **Deneysel: liquid glass görünümü** (`liquid-glass`, varsayılan kapalı) ve **açıkken arka plan bulanıklığı** (`liquid-glass-blur`,
  varsayılan kapalı). Görünüm hâlâ geliştirilebilir. Ayarlar → Görünüm ve `di-config`. Ayrıntı README'de. Mevcut temalara ve animasyonlara dokunmaz.
- `tests/glass-body.sh` (`BODY=... tests/headless-smoke.sh`): glass kontrolleri ve `MEASURE=1` ile CPU ölçümü;
  `tests/smoke-body.sh` disable/enable döngüsüne bulanıklık efekti sızıntı kontrolü eklendi.

### Davranış değişiklikleri (güncellerken fark edeceksin)

- **Pano geçmişi varsayılan olarak KAPALI.** Eskiden açıktı. Kullanmak istiyorsan Ayarlar → Özellikler → *Pano geçmişi*
  ya da `di-config set clipboard-history true`. Ayarı daha önce elle `true` yapmış olanlar etkilenmez.
  Açıkken `org.freedesktop.Secret` ailesi, `x-secret` ve `*passwordmanager*` biçimleri de (`x-kde-passwordManagerHint` zaten vardı) atlanır.
- **Claude gerçek kotası (`claude-real-usage`)** kapalı kalır ama artık:
  - Ayarlar penceresinde açarken ne okunduğunu (`~/.claude/.credentials.json`) ve nereye gittiğini (`api.anthropic.com`)
    söyleyen bir **onay penceresi** çıkar;
  - kodu tek bir yerde yalıtılmıştır (`lib/claudeRealQuota.js`); kart ile kota uyarıları eskiden ayrı ayrı istek atıyordu,
    şimdi tek bir istek paylaşılır (en az dakikada bir);
  - **kapanma kuralları:** dosya yoksa/okunamıyorsa ya da HTTP 401/403 gelirse özellik hemen ve sessizce kapanır
    (ayar `false` olur); ağ/5xx hatalarında art arda 3 başarısızlıktan sonra kapanır, başarılı istek sayacı sıfırlar;
    **süresi dolmuş anahtar** hata sayılmaz (istek yok, son değerler kalır, dosya sonraki yoklamada yeniden okunur);
  - anahtar, `Authorization` başlığı ve istek ayrıntıları hiçbir log ya da hata mesajına girmez.
- **`di-claude-hook` sırları maskeler** (en iyi çaba, garanti vermez): `Bearer`/`Authorization` değerleri, `--password`/`--token`/`--secret`/`--api-key`,
  `password=`/`token=`/`api_key:` atamaları, URL içi parola, `curl -u`, `sk-ant-…`, `ghp_…`/`github_pat_…`, AWS anahtar kimlikleri,
  Slack/GitLab belirteçleri ve JWT'ler D-Bus'a ve island'a gitmeden önce `*****` olur. Yalnızca değer maskelenir.
- **Claude köprüsü** (`ClaudeEvent`) hız sınırlıdır (20 patlama, saniyede 5) ve en fazla 32 "çalışıyor" oturumu izler.
- **Müzik kapakları:** https adresi çözülüp yerel/özel ağa giden adresler reddedilir; Soup'un gerçekten bağlandığı adres de kontrol edilir.
- **Zamanlayıcılar:** kullanıcının gördüğü süreler (otomatik kapanma, bildirim süreleri) artık tam saniye hizasına
  yuvarlanmaz (1 sn'ye kadar sapma vardı). Yalnızca arka plan yoklaması birleştirilmiş zamanlayıcı kullanmaya devam eder.
- **`install.sh`** hata durumunda "Bitti" demeden çıkış kodu 1 ile durur; `glib-compile-schemas` yoksa söyler; `di-claude-hook` da bağlanır.

- **Hover (akıcılık turu):** imleç adanın üstünde en az 60 ms durmadan ada açılmaz (eskiden anında; `hover-expand-delay` bundan büyükse o geçerli). Açık ada kenarının **8 px dışına kadar hover sayılır** (görünmez bir pay: bu bantta altındaki pencereler tıklama almaz). Yeni açılan ada 250 ms'den önce kapanmaz; kenarda titreme (900 ms içinde tekrar çıkış) kapanma bekleyişini en çok 3 katına uzatır.
- **Animasyon süreleri** tek tabloda (`lib/constants.js`); aynı türdeki animasyonlar aynı süre/easing'i kullanır (ör. tüm kayarak giriş 260 ms, tüm pop 400 ms, tüm süzülmeler 500 ms). Küçük sapmalar: ajan paneli girişi 160→220, Claude pill çıkışı 200→120, çubuklar 380→500 ms.

### Düzeltmeler

- Eklenti kapanırken/yeniden kurulurken **sızan zamanlayıcılar**: kaynak izleme (10 sn'lik `/proc` yoklaması), izin sırası (450 ms),
  Wi-Fi bağlanıyor göstergesi (20 sn), arama odak `idle`'ı.
- "Uyanık tut" çift dokunuşta bir inhibit kaydı sızdırıyordu (isteklere sıra eklendi).
- Açık island içeriği yeniden ölçülünce (arama sonuçları, ajan paneli, mixer…) her seferinde tüm modüllerin yoklanması:
  100 ms'de bir yeniden ölçümde 6 sn'de 59 yoklama → 6.
- Süreç listesi: aynı anda iki `/proc` anlık görüntüsü gürültülü CPU % üretiyordu.
- Müzik: hızlı A→B→A şarkı değişiminde yanlış başlık; her oynatıcı özelliği değişiminde sonsuz animasyonların başa sarması;
  proxy hatasından sonra oynatıcının bir daha bulunmaması.
- Bir modülün yapıcısı hata verirse tüm island "• • •" kalıyordu.
- Hover çıkış-giriş arasında içerik 90 ms takılıyordu; Claude halkası aynı değer için animasyonu yeniden başlatıyordu.

### Performans

- Renk geçişlerinde (700 ms) aynı `set_style` metni her karede tekrar yazılmıyor.
- Claude "çalışıyor" dalgası ve dış çizgi yenilemesi ~30 fps ile sınırlı (başsız ölçüm: boşta 17, dalga 72 → 54 CPU tiki / 10 sn).
- Gizliyken (genişlemiş adada pill, kapalı adada karo) çizim ve güncelleme yok: Claude dalgası zaman çizgisi duraklatılır (gizliyken faz ilerliyordu), `Meter` gizliyken yazmaz ve görününce en yeni değeri uygular.
- Saat etiketleri yalnızca değişince atanıyor (aynı metin de yeniden yerleşim kuyruğuna giriyordu).

### Testler

- Yeni: `claudeRealQuota.test.js`, `claudebridge.test.js`, `tests/headless-quota-failure.sh`; `artfetch`, `cliplist`, `claudehook` testleri genişletildi.
