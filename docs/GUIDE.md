# Damla — ayrıntılı kılavuz

Kısa tanıtım ve kurulum: [README](../README.md).

Bu kılavuzdaki `lib/…` ve `modules/…` yolları eklenti klasörüne göredir: `damla@10sinan.github.io/lib/…`.

Üst panelde, ekranın üst kenarından damla gibi sarkan **üç koyu hap**. **Tıklama yok**: her şey üstüne gelince açılır, imleç çekilince kapanır.

```
[ sol: istatistik ]  (Activities yerine)     [ orta: saat + müzik ]     [ sağ: ses/Wi-Fi/pil ]
```

| | Panelde (kapalı) | Üstüne gelince |
|---|---|---|
| **Sol** (Activities'in yerine) | simge + değer: işlemci `8%`, bellek `62%` (seçilebilir); uyarıda sarı / kırmızı | CPU, RAM, sıcaklık, ağ, pil, **GPU**, **disk** karoları · son 60 sn'nin **canlı CPU / RAM / ağ grafiği** · **en çok CPU ve bellek kullanan 3 uygulama** |
| **Orta** (saatin yerine) | saat, bildirim noktası, **müzik (kapak + equalizer)** | en üstte **büyük saat + tarih** · **müzik kartı** · **takvim** (ay görünümü, ‹ › ile ay değiştir, başlığa tıkla = bugün) · **bildirim listesi** (tıkla = aç, × = kapat, Temizle) |
| **Sağ** (Quick Settings) | Wi-Fi sinyali, ses, Bluetooth (bağlıyken), Rahatsız Etme (açıkken), pil + yüzde | sekme yok. Ses + parlaklık kaydırıcıları, Wi-Fi ve Bluetooth kartları, simge şeridi (Karanlık, Gece ışığı, Rahatsız etme, Güç modu, Uyanık tut, Uçak modu), pil + ekran görüntüsü, ayarlar, kilit, güç |

- **Super+S:** GNOME'un Quick Settings kısayolu (varsayılan `Super+S`, GNOME Ayarlar → Klavye'den değiştirdiysen o tuş) GNOME menüsü yerine **sağ island'ı** açar. Fare olmadan da açık kalır. Kapatmak için tekrar `Super+S`, `Esc` ya da island dışına tıklama yeter; dışarı tıklama yalnızca island'ı kapatır, alttaki pencereye geçmez. `shortcut-qs=false` ile GNOME'un menüsü geri gelir. Sağ island kapalıyken ya da tam ekranda kısayol yine GNOME'un menüsünü açar.
- **Sol island ve Activities:** Island, GNOME'un Activities düğmesinin yerini alır. Genel bakış yine **Super** tuşuyla (ve varsa hot corner ile) açılır. Düğmeyi geri istersen `damla-config`'ten sol island'ı kapat: `stats-enabled=false`.
- **Wi-Fi ›:** island içinde yakındaki ağları listeler. Bir ağa tıklayınca bağlanır; şifreli yeni ağlarda şifreyi GNOME'un kendi penceresi sorar.
- **Bluetooth ›:** eşleşmiş cihazları listeler. Tıklayınca bağlanır ya da bağlantıyı keser.
- **Kaydırıcılar:** Sürüklerken imleç island'ın dışına çıksa da island açık kalır.
- **GNOME menüleri:** GNOME'un kendi takvim ve Quick Settings menüleri kullanılmaz; yalnızca klavye kısayolu (`Super+V`) ile açılırlar.
- **Sağ ikon satırı:** Menü çubuğu tarzında, Cairo ile çizilmiş özgün vektör ikonlar (`lib/glyphs.js`): Wi-Fi yelpazesi (sinyale göre 0-3 yay yanar, kapalıyken üstü çizili), dalgalı hoparlör (sessizde çarpı), Bluetooth, Rahatsız Etme ayı ve yuvarlak köşeli pil. Pilde doluluk yuvarlak bir dolgu olarak çizilir; %20 ve altında kırmızı, şarjdayken yeşil ve içinde şimşek vardır. Hepsi 16 px'lik aynı çizgide, eşit aralıkla durur. Bluetooth ve Rahatsız Etme yalnızca ilgiliyken görünür. Mikrofon, kamera, konum, ekran paylaşımı gibi nadir GNOME göstergeleri yalnızca görünür oldukları sürece eklenir. Hazır ikon seti kullanılmadığı için lisans sorunu yoktur.

### Müzik

Spotify, tarayıcılar (YouTube Music dahil), VLC, Rhythmbox gibi **MPRIS** destekleyen her oynatıcıyla çalışır:

- **Kart hep yerinde:** Müzik çalmıyorken de durur; oynatıcı yoksa "Müzik çalmıyor" yazar, düğmeler sönüktür.
- **Panelde:** Çalarken küçük kapak ve hareketli equalizer görünür. Müzik durunca ya da oynatıcı kapanınca kaybolur ve pill eski genişliğine döner.
- **Üstüne gelince:** Saatin altında kart açılır. Kartta kapak, başlık, sanatçı, albüm, ilerleme çubuğu ve ⏮ ⏯ ⏭ düğmeleri vardır. İlerleme çubuğuna tıklayınca şarkıda o noktaya atlar.
- **Şarkıya göre renk:** Kartın zemini kapağın bulanık, koyulaştırılmış halidir; kapak kartın sol kenarını kaplar ve sağa doğru zemine erir. Kapaktan ayrıca **iki renk** çıkarılır (beyaz çerçeve gibi kenarlar yok sayılır; tek renkli kapakta ikinci renk komşu bir ton olur); equalizer ve island'ın gövdesi bu renkleri alır. Oynat düğmesi ve ilerleme çubuğu beyazdır. Şarkı değişince kapak bastığın yöne kart gibi döner, zemin çapraz solarak değişir.
- **Hareket:** Çalarken equalizer çubukları (kartta 5 adet, iki renkli) oynar; GNOME'da animasyonlar kapalıysa farklı boylarda sabit durur. **Müzik çalarken island'ın gövdesi de albüm renginde iki renkli bir gradient'e dönüşür** (panelde, açıkken ve şarkı değişimi önizlemesinde), alt kenarındaki ışık albüm renginde yanar; duraklayınca ya da müzik bitince 0,7 sn'de tema rengine geri döner.
- **Şarkı değişince:** Island kısa süre (4 sn) kapak, başlık ve sanatçıyla açılır. `music-popup` ile kapatılabilir.
- Birden çok oynatıcı varsa çalan, yoksa en son çalan gösterilir.
- Kapaklar `file://` (yalnızca normal dosya) ya da `https://` adresinden alınır, en fazla 8 MB. `https` için yalnızca oynatıcının bildirdiği kapak adresi istenir, başka bir şey gönderilmez. Kapak adresini oynatıcı (tarayıcıda web sayfası) belirlediği için `http://`, yönlendirmeler ve yerel ağ adresleri (`localhost`, `192.168.x.x`, `10.x.x.x`, `.local` …) reddedilir; bunlarda kapak görünmez.
- `dynamic-music-pill` eklentisi dock'ta çalışmaya devam eder; ikisi birbirini etkilemez.

### Pano geçmişi

**Varsayılan olarak kapalıdır** (kopyaladığın her şeyi okuduğu için). Açmak: Ayarlar → Özellikler → *Pano geçmişi* ya da `damla-config set clipboard-history true`.

Açıkken sağ island'ın alt satırında **pano düğmesi** çıkar, **Pano** sayfasını açar ve **son 10 kopya** orada listelenir (metin ve resim; resimler küçük resimle). Bir kayda tıklayınca **panoya geri konur**, sen istediğin yere kendin yapıştırırsın (otomatik yapıştırma yok: terminalde ve bazı uygulamalarda yanlış çalışır). Liste 5-6 satırdan uzunsa tekerlekle kayar, **Temizle** hepsini siler.

- **Yalnızca bellekte tutulur**, diske hiçbir şey yazılmaz; oturumu ya da eklentiyi kapatınca silinir. Ayar değiştirince (island'lar yeniden kurulurken) silinmez.
- Parola yöneticilerinin ve gizli bilgi servislerinin "bu gizli" işaretiyle (`x-kde-passwordManagerHint`, `org.freedesktop.Secret…`, `x-nspasswordmanager` vb.) kopyaladığı içerik hiç okunmaz. Bu işaret uygulamanın iyi niyetine bağlıdır: işaretlemeyen bir uygulamadan kopyalanan parola listeye girer.
- Aynı şeyi tekrar kopyalarsan yeni satır eklenmez, üste taşınır. Çok uzun metinler 20 000 karakterde, 8 MB'tan büyük resimler hiç kaydedilmez.
- `clipboard-history=false` (varsayılan) ile izleme tamamen durur, pano düğmesi ve sayfası kaybolur. Kurulu `gnome-clipboard` gibi bir pano eklentisiyle birlikte çalışır, ikisi birbirini etkilemez.

### Olay göstergeleri

Orta island, makinede bir şey olunca kısa süre kendiliğinden açılır (sinyallerle çalışır, polling yok):

| Olay | Gösterim |
|---|---|
| Şarj kablosu takıldı / çıkarıldı | `⚡ Şarj oluyor · %62`; takılınca hap pil yüzdesine kadar yeşil sıvıyla dolar |
| Pil %20 ve %10'a düştü | `Pil düşük · %19 kaldı` (sarı / kırmızı) |
| Wi-Fi bağlandı / koptu | `EvAğı · Bağlandı`, `Bağlantı koptu` |
| Bluetooth cihazı bağlandı / ayrıldı | `Kulaklık · Bağlandı` (cihazın simgesiyle) |
| Mikrofon / kamera kullanılıyor | turuncu / yeşil nokta |
| CPU 90°C'yi geçti | `Sistem ısındı · CPU 92°C` (kırmızı) |
| RAM %90'ı geçti | `Bellek az · %93 dolu` |
| Disk (`/`) %95'i geçti | `Disk dolmak üzere · %97 dolu · 12 GB boş` |
| Caps Lock / Num Lock açıldı-kapandı | `AA · Caps Lock · Açık` (GNOME bunlar için hiçbir gösterge vermez) |
| Klavye düzeni değişti | `TR · Türkçe (Q)` |
| Toplantı modu açıldı / bitti | `Bildirimler susturuldu` / `Bildirimler yeniden açık` |
| Güç tasarrufu açıldı / kapandı | `Pil %19 · ekran ve işlemci kısıldı` |

Sıcaklık, bellek ve disk 10 saniyede bir okunur. Her uyarı eşik aşılınca bir kez gösterilir ve değer tekrar düşünce (85°C, %85, %92) yeniden kurulur. Başlangıçta ilk değerler yalnızca kaydedilir, olay üretilmez. Island o sırada açıksa (sen kullanıyorsan) olay gösterilmez. Hangi olayların açık olduğunu `damla-config` → **Olaylar** sekmesinden seçersin.

Orta island ayrıca kısa süreli **etkinlikler** gösterir:
- **Ses / parlaklık:** tuşa basınca GNOME'un ortadaki kutusu yerine island açılır ve içi soldan seviyeye kadar **sıvıyla dolar** (solda simge, sağda yüzde). Seviye değişince sıvı oraya akar, çalkalanır ve durulur; tuş basılı tutulursa island yeniden açılmadan yerinde güncellenir. Rengi vurgu renginin, beyaz yazı okunacak kadar koyulaştırılmış halidir; %100'ün üstündeki ses turuncudur. GNOME'da animasyonlar kapalıysa sıvı doğrudan seviyede ve düz durur.
- **Bildirim önizleme:** yeni bildirim gelince island uygulama, başlık ve metinle açılır.
  - Önizlemenin kendisine tıklamak bildirimi açar; sağ tık önizlemeyi kapatır; üstüne gelince süre durur.
  - Rahatsız Etme ayarına uyar.
  - Tam ekranda island gizlidir: kritik bildirimi GNOME'un kendi balonu gösterir, diğerlerinin sonuncusu tam ekrandan çıkınca island'da çıkar.
- Caps Lock, klavye düzeni gibi diğer OSD'ler ve tam ekrandaki değişiklikler GNOME'un kendi göstergesinde kalır.

- **Hover:** Üstüne gelince hemen, yaylanarak açılır. İmleç çekilince 150 ms sonra kapanır. İmleç yokken 5 sn sonra kendiliğinden kapanır.
- **Liquid glass:** Island gövdesi yarı saydam cam gibidir: ekranın üst kenarından omuzlarıyla sarkar, yukarıda koyu, aşağıda açıktır; ışık yalnızca alt kenarda durur, çevre çizgisi yoktur. Açıkken de şekil aynıdır. Gücü `glass-strength` (0-100, varsayılan 60) ile ayarlanır; `0` düz, opak gövdedir. Müzik çalarken albüm renkleri de camın içinden görünür.
- **Liquid glass görünümü (`liquid-glass`, varsayılan KAPALI):** Island **açıkken** gövde gerçek bir cam parçası gibi davranır: arkasındaki pencerelerin, duvar kağıdının ve panelin canlı bir kopyası (`Clutter.Clone`) bir GLSL shader'dan (`lib/glass.js`) geçer. Kenara yaklaştıkça arka plan kavisli bir cam kenarından bakılıyormuş gibi bükülür (kırılma), en çok büküldüğü yerde kırmızı ve mavi hafifçe ayrışır, ışık yalnızca alt kenarda parlak bir çizgi bırakır; üst kenarda bükülme olmaz. Omuzlar ve yuvarlak köşeler shader'da kenar yumuşatmalı olarak kesilir. Temalar ve albüm renkleri camın tonu olarak aynen çalışır. Kapalı (compact) island panelin üstünde durduğu için bükecek bir şey yoktur; orada ucuz görünüm kalır (yukarıda koyu, aşağıda açık yarı saydam gövde, yalnızca alt kenarda ışık) ve kopya gizlenir, maliyeti olmaz. Açıkken `glass-strength`'i (Ayarlar'da "Klasik cam gücü") geçersiz kılar.
  - **Görünüm ayarları** (Ayarlar → Genel → *Liquid glass*, ya da `damla-config`). Hepsi **anında** uygulanır, island yeniden kurulmaz (`extension.js` `GLASS_LIVE_KEYS` → `Island.setGlassConfig` → `LiquidGlass.configure`):

    | ayar | aralık (varsayılan) | ne yapar |
    |---|---|---|
    | `liquid-glass-refraction` | 0–100 (60) | kenarın arkasını ne kadar büktüğü; 0 = düz cam |
    | `liquid-glass-rim` | 8–48 px (24) | bükülen kenar bandının genişliği |
    | `liquid-glass-tint` | 0–100 (40) | camın koyuluğu; açık arka planda yazı okunurluğu |
    | `liquid-glass-highlight` | 0–100 (50) | alt kenardaki ışık |
    | `liquid-glass-dispersion` | 0–100 (40) | kenarda kırmızı / mavi ayrışma |
    | `liquid-glass-blur` | açık/kapalı (kapalı) | **Buzlu cam:** camın içinden görüneni bulanıklaştırır (`Shell.BlurEffect`, ACTOR modunda, kırılmadan önce) |
    | `liquid-glass-blur-radius` | 2–30 px (10) | buzlu camın bulanıklık miktarı |

    **Hazır ayarlar** (yalnızca Ayarlar penceresinde): *Berrak*, *Buzlu*, *Güçlü*, *Sade*; değerler hiçbirine uymuyorsa *Özel* görünür. **Önizle** anahtarı Ayarlar penceresi açıkken orta island'ı açık tutar, böylece kaydırıcıların etkisi anında görülür. Pencere kapanınca ve her girişte kendiliğinden kapanır (`liquid-glass-preview`).
  - **Blur my Shell ile:** kopya `panelBox`'ı değil yalnızca `Main.panel`'i içerir. Blur my Shell panel blur'unu `panelBox`'a, `Main.panel`'in yanına koyar ve bu efekt çizildiği tamponu okur; camın içinde ikinci kez çizilince gerçek panelin blur'unu bozuyordu. Uyumluluk kontrolü: `EXTRA_EXT=blur-my-shell@aunetx BODY=tests/bms-body.sh tests/headless-smoke.sh 1 <klasör>` (headless'ta BMS blur'u yazılım GL'de çalışmadığı için yalnızca panelin island açılınca değişmediğini doğrular).
  - Bilinen sınır: kopya yalnızca pencereleri, duvar kağıdını ve paneli içerir; dock gibi diğer shell öğeleri ve yan yana duran öbür island'lar camın içinde görünmez.
- **Ayarlar:** Hepsi `damla-config` terminal arayüzünden değiştirilir ve **anında** uygulanır.
- **Gizlenme:** Tam ekran uygulamalarda panelle birlikte gizlenir. Etkinlikler ekranında görünür kalır.
- **Island'ları gizle (`auto-hide`, varsayılan KAPALI):** Island'lar üst kenarın içinde durur. Fare üst kenara (panel + 18 px, yalnızca ana ekran) gelince en yakındaki damla gibi sarkıp hapa yayılır; üstüne gelince açılır, fare gidince yaklaşık yarım saniye sonra geri çekilir. Fare düğmesi basılıyken (pencere sürüklerken) belirmez. Ses, parlaklık, bildirim ve "şimdi çalıyor" gelince ilgili hap inip gösterir ve yeniden gizlenir; Super+S çalışır. GNOME'un üst paneli yerinde kalır. Hangi hapın çıkacağı: `lib/edgePick.js`; fareyi izleyen: `lib/edgeReveal.js`.
- **Üst paneli gizle (`hide-panel`, varsayılan KAPALI):** GNOME'un üst paneli ve üzerindeki diğer simgeler (başka eklentilerinkiler de) görünmez ve tıklama almaz; yalnızca island'lar kalır. Panelin yeri boş bırakılır, böylece haplar pencere düğmelerini örtmez. *Island'ları gizle* de açıksa pencereler bütün ekranı kaplar; hap bu kez yalnızca fare ekranın en üst 2 pikseline değince gelir, çünkü hemen altında pencerelerin başlık çubuğu vardır. Hap inince altındaki düğmeleri örter, fare uzaklaşınca çekilir.
- **Veri okuma:** Veriler `/proc`, `/sys` ve shell servisleri (Gvc, NetworkManager, GnomeBluetooth, PowerProfiles) üzerinden **asenkron** okunur; ana thread bloklanmaz.
- **Tasarım:** Tamamen özgündür; üçüncü taraf ikon ya da karakter kullanılmaz.

## Kurulum

Gereksinimler: **GNOME Shell 50**, `glib-compile-schemas` (Fedora: `glib2-devel`, Debian/Ubuntu: `libglib2.0-bin`), isteğe bağlı `python3` (`damla-config` ve Claude hook'u için).

```bash
git clone https://github.com/10sinan/damla.git
cd damla
./install.sh        # şemayı derler; eklentiyi, damla-config'i ve damla-claude-hook'u ~/.local altına symlink'ler
# → oturumu BİR KEZ kapatıp tekrar aç (Wayland'da shell yeniden başlatılamaz)
gnome-extensions enable damla@10sinan.github.io
```

`install.sh` hiçbir dosyayı kopyalamaz, yalnızca symlink kurar; klasörü taşırsan ya da silersen eklenti de gider. Eklenti yolunda symlink olmayan bir klasör varsa hata verip durur. `~/.local/bin` PATH'te olmalıdır (aksi halde betik hatırlatır).

Sonraki **ayar** değişiklikleri için tekrar giriş gerekmez. Yalnızca **kod** değişince
tekrar giriş gerekir; GJS modülleri önbellekte tuttuğu için `disable`/`enable` yetmez.

## Ayarlar penceresi

GNOME **Uzantılar** uygulaması → Damla → ⚙ (ya da `gnome-extensions prefs damla@10sinan.github.io`): island'lar, dil, tema, vurgu rengi, özellikler, zamanlama ve modüllerin açılıp kapanması / sırası / panelde gösterimi. (Eklentinin ayar penceresinin görünmesi için eklenti dosyası ilk kez eklendiyse oturumu bir kez kapatıp açmak gerekir.) Aynı ayarlar terminalden de yapılabilir:

## Özelleştirme: `damla-config`

```bash
damla-config            # etkileşimli terminal arayüzü
```

| Tuş | İşlev |
|---|---|
| `↑` `↓` | gez |
| `←` `→` (`+` `−`) | sayıyı / seçimi değiştir |
| `Space` | aç/kapa, modülü göster/gizle |
| `Enter` | (renkte) `#rrggbb` gir |
| `Tab`, `1`–`7` | sekme: Genel · Zamanlama · Görünüm · Orta · Sol · Sağ · Olaylar |
| `J` / `K` | modülü aşağı / yukarı taşı |
| `p` | (orta modüller) panelde de göster |
| `r` / `R` | seçili ayarı / hepsini varsayılana döndür |
| `q` | çık |

Komut satırından (betikler için):

```bash
damla-config list
damla-config set hover-expand-delay 0
damla-config set leave-collapse-delay 150
damla-config set center-modules cpu,ram,temp,net,battery
damla-config set center-compact-modules cpu,ram,temp      # panelde görünenler
damla-config set accent-color '#5ab8ff'
damla-config reset                                       # hepsini varsayılana döndür
```

| Anahtar | Varsayılan | Anlamı |
|---|---|---|
| `center-enabled` / `stats-enabled` / `qs-enabled` | açık | orta / sol (istatistik) / sağ island |
| `expand-on-hover` | açık | üstüne gelince aç (tek açılma yolu) |
| `auto-hide` | kapalı | island'lar üst kenarda gizli durur, fare yaklaşınca en yakındaki damlar |
| `hide-panel` | kapalı | GNOME'un üst paneli görünmez, yalnızca island'lar kalır; `auto-hide` ile birlikte pencereler bütün ekranı kaplar |
| `hover-expand-delay` | 0 ms | açılmadan önce bekleme |
| `leave-collapse-delay` | 150 ms | imleç çekilince kapanmadan önce bekleme |
| `auto-collapse` | 5000 ms | imleç yokken kendiliğinden kapanma (0 = asla) |
| `animation-duration` / `spring` | 420 ms / açık | animasyon hızı: damlama ve açılma (küçük = hızlı, `0` = animasyonsuz), yaylanma |
| `poll-compact` / `poll-expanded` | 2000 / 1000 ms | veri yenileme aralığı |
| `center-modules` | music, calendar, notifications, claude | orta island içeriği (müzik kartı saatin altında, takvim/bildirimler yanyana) |
| `center-compact-modules` | music | saatin yanında panelde görünenler |
| `stats-modules` | workspaces, cpu, ram, temp, net, battery, gpu, disk, graph, procs | sol island içeriği |
| `stats-compact-modules` | cpu, ram, disk | sol pill'de panelde görünenler |
| `events` | power, battery-low, wifi, bluetooth, privacy, thermal, memory, disk, lockkey, layout, meeting, powersaver | island'ı kısa süre açan olaylar |
| `language` | tr | arayüz dili: `tr` (Türkçe) ya da `en` (English). Cihazın diline **bağlı değildir**; yalnızca buradan değişir |
| `theme` | ink | `ink`, `midnight`, `sunset`, `forest`, `rose` |
| `accent-color` | boş | vurgu rengi (#rrggbb); boş = temanın rengi |
| `clipboard-history` | kapalı | son 10 kopyayı bellekte tut, sağ island'da göster |
| `meeting-mode` | açık | mikrofon/kamera kullanılırken Rahatsız Etme |
| `auto-power-saver` / `auto-power-saver-level` | açık / 20 | düşük pilde Güç Tasarrufu / pil yüzdesi eşiği |
| `shortcut-qs` | açık | Super+S (GNOME'un Quick Settings kısayolu) sağ island'ı açar |
| `screenshot-preview` | açık | ekran görüntüsü küçük resmi (bildirim önizlemeye bağlı) |
| `layout-version` | 7 | iç kullanım: eski kayıtlı listelerin otomatik taşınması |
| `qs-modules` | sliders, toggles, clipboard, system | sağ island'da hangi bölümlerin ve sayfaların görüneceği ve Genel'deki sıraları |
| `show-seconds` | kapalı | island saatinde saniye |
| `osd-enabled` | açık | ses/parlaklık göstergesi island'da |
| `music-popup` | açık | şarkı değişince kısa önizleme |
| `notification-preview` | açık | bildirimler island'da |
| `notification-duration` | 5000 ms | önizleme süresi (kritik bildirimler en az 10 sn) |

## Bilinen sınırlamalar

- **Yalnızca GNOME Shell 50.** `metadata.json` başka sürüm içermez; `addTopChrome`, OSD ve overview'un özel alanları gibi dahili API'ler sürümler arasında değişir.
- **Yalnızca ana monitör:** island'lar birincil monitörün panelinde durur.
- **Panel öğelerine bağımlılık:** saat, Quick Settings ve Activities düğmeleri gizlenir (silinmez); bu düğmeleri değiştiren başka eklentilerle çakışabilir.
- **Özel/dahili API'ler:** arama (`Main.overview` içi), `panel.toggleQuickSettings` yaması, OSD ve bildirim balonu yönlendirmesi GNOME güncellemesinde kırılabilir; kırılınca ilgili özellik GNOME'un kendi davranışına döner.
- **Kod değişince oturum kapatıp açmak gerekir** (Wayland'da shell yeniden başlatılamaz); yalnızca ayar değişiklikleri anında uygulanır.
- **Claude kartı bir tahmindir** (yerel kayıtlardan); gerçek kota belgelenmemiş bir adrese dayanır ve her an çalışmayabilir.
- **Açık ajan listesi** Claude Code'un hangi terminalleri açık tuttuğunu bilmez; kapatılmış oturum 30 dk "boşta" görünebilir.
- **Pano geçmişi** yalnızca metin ve PNG alır; "gizli" işaretini göndermeyen uygulamaların kopyaları listeye girer.
- Arayüz Türkçe ve İngilizce'dir.

## Güvenlik ve gizlilik

Eklenti kendi makinende çalışır, telemetri ya da kullanım istatistiği göndermez. Varsayılan ayarlarda ağa çıkan tek şey **müzik kapağı** indirmesidir; Claude gerçek kotası isteğe bağlıdır. Ağ kullanan ya da başka uygulamaların dosyalarına dokunan her şey aşağıda:

| Ne | Ne okur / nereye gider | Varsayılan |
|---|---|---|
| **Claude gerçek kotası** | `~/.claude/.credentials.json` içindeki giriş anahtarını okur, `https://api.anthropic.com/api/oauth/usage` adresine gönderir (başka hiçbir yere; yönlendirme izlenmez). **Bu adres belgelenmemiştir.** Anahtar kaydedilmez ve loglanmaz. Başarısız olursa özellik kendini kapatır (kurallar yukarıda). Kod iki dosyada yalıtılmıştır: anahtarı okuyup isteği gönderen `lib/claudeFetch.js` ve onu çalıştıran `lib/claudeRealQuota.js`. | **Kapalı**; açarken onay penceresi |
| **Pano geçmişi** | Kopyaladığın metin/PNG'yi son 10 kayıt olarak yalnızca bellekte tutar, diske yazmaz. Parola yöneticisi işaretli kopyalar atlanır. | **Kapalı** |
| **Claude kullanım kartı / ajan paneli** | `~/.claude/projects/**/*.jsonl` oturum kayıtlarını **yerelde** okur; hiçbir şey dışarı gitmez. Ajan panelinde yalnızca oturum sayıları görünür; proje, komut ve dosya adları gösterilmez. Ajan paneli: `claude-agents-panel`. | Açık |
| **Claude damlaları** | Yalnızca damla varken, 5 saniyede bir o oturumun `~/.claude/projects` altındaki kaydının sonuna, `claude` işleminin `/proc` bilgisine ve Claude Code'un durum dosyasına (`~/.claude/sessions/<pid>.json`: meşgul mü, boşta mı; belgelenmemiştir, yoksa atlanır) bakar: Esc'e bastın mı, terminal kapandı mı? Yalnızca okur, hiçbir şey saklamaz ve göndermez. `claude-notify` ile kapanır. | Açık |
| **Müzik kapağı** | Oynatıcının verdiği `file://` ya da `https://` adresinden kapak indirir (`modules/music.js`, adres kontrolleri `lib/artFetch.js`). https isteği yalnızca o adrese gider: kapak sunucusu IP adresini ve hangi kapağın istendiğini görür; çerez ya da hesap bilgisi gönderilmez. Ad önce çözülür ve yerel/özel ağa çıkan adresler reddedilir; yönlendirme izlenmez, 8 MB sınırı vardır. Yalnızca PNG, JPEG, GIF ve WebP açılır; boyut dosya başlığından okunur, yaklaşık 16,8 megapikselden (4096 × 4096) büyüğü açılmadan reddedilir. Ayrı bir ayarı yok: kapatmak için `music`'i `center-modules` ve `center-compact-modules`'ten çıkar. | **Açık** (oynatıcı bir kapak adresi verdiğinde) |
| **Claude bildirim köprüsü** | `tools/damla-claude-hook` → yerel D-Bus nesnesi `/org/gnome/Shell/Extensions/Damla` → island. Aynı kullanıcının başka süreçleri de bu nesneyi çağırabilir: bildirimler hız sınırlıdır (20 patlama, saniyede 5); izin isteklerinde hız sınırı yoktur, ekrandakinin arkasında en fazla 8 istek bekler, fazlası Claude Code'un kendi penceresine düşer. İzin düğmeleri hiçbir şeyi kendiliğinden onaylamaz. | Bildirim açık, izin düğmeleri **kapalı** |

**Hook'ta sır maskeleme en iyi çabadır.** `damla-claude-hook`, Claude Code'un araç girdilerini (komutlar, mesajlar) D-Bus'a ve island'a göndermeden önce bilinen kalıplarla maskeler: `Authorization:`/`Bearer` değerleri, `--password`/`--token`/`--secret`/`--api-key` bayrakları, `password=`/`token=`/`api_key:` atamaları, URL içi `kullanıcı:parola@` ve uzun `belirteç@`, `curl -u`/`--user`, `mysql -p…`, `sshpass -p`, `redis-cli -a`, `sk-ant-…`/`sk-proj-…`, `ghp_…`/`github_pat_…`, `npm_…`, `hf_…`, `AIza…`, `sk_live_…`, AWS anahtar kimlikleri, Slack/GitLab belirteçleri, Slack webhook adresleri, özel anahtar blokları ve JWT'ler `*****` olur (yalnızca değer; komutun kalanı okunur kalır). Bu **kalıp eşlemesidir, garanti değildir**: tanınmayan biçimdeki ya da adı belli olmayan bir sır maskelenmeyebilir. Ekran paylaşırken ya da hassas işlerde izin düğmelerini (`claude-permission-buttons`) ve Claude bildirimlerini (`claude-notify`; proje adını gösterir) kapalı tut.

Eklenti `eval` ya da gizlenmiş kod içermez; alt süreç olarak yalnızca Ayarlar uygulamasını (`gnome-control-center`) açar.

### Güvenlik açığı bildirme

Bir güvenlik sorunu bulursan lütfen **herkese açık bir issue açma**. GitHub'ın özel bildirim özelliğini kullan:
depoda **Security** sekmesi → **Report a vulnerability** → formu doldur. Bildirim yalnızca depo sahibine görünür.
Ne olduğunu, nasıl yeniden üretileceğini ve etkilediği sürümü yazman yeterli. (Bu seçenek görünmüyorsa depo
ayarlarında *Private vulnerability reporting* henüz açılmamış demektir; o zaman normal bir issue ile yalnızca
"özel iletişim istiyorum" yaz, ayrıntıyı yazma.) Desteklenen sürüm ve hassas alanlar: [SECURITY.md](../SECURITY.md).

## Nasıl çalışıyor?

### Panel yerini alma (`lib/panelSlot.js`)

Saat (`dateMenu`), Quick Settings ve Activities düğmeleri **silinmez**:

- Görünmez yapılırlar (`opacity 0`), ama panelde kalıp yer kaplamaya devam ederler.
- Kapladıkları genişlik island'ın genişliğine ayarlanır. Böylece paneldeki diğer öğeler island'ın altına kaymaz.
- Menüleri (takvim, Quick Settings) ve kısayolları (`Super+V`, Super ile genel bakış) aynen çalışır.
- `disable()` opaklığı ve doğal genişliği geri verir.

### Toplantı modu

Mikrofon ya da kamera kullanılmaya başlayınca (Meet, Zoom, Teams, sesli arama, kayıt) **Rahatsız Etme otomatik açılır**, bırakılınca 10 saniye sonra eski haline döner. Kurallar:

- 2 saniye beklenir; mikrofonu kısa süre deneyince açılmaz. Aramadaki kısa kesintilerde de hemen kapanmaz.
- Rahatsız Etme zaten açıksa dokunulmaz ve asla kapatılmaz.
- Arama sırasında Rahatsız Etme'yi kendin kapatırsan eklenti karışmaz.
- Eklentinin açtığı bilgisi ayarlarda saklanır; oturum ortasında çökme ya da çıkış olursa bir sonraki açılışta geri alınır. Eklentiyi kapatmak da hemen geri alır.
- `meeting-mode=false` ile tamamen kapatılır.

### Otomatik güç tasarrufu

Pil %20'nin (ayarlanabilir) altına düşünce ve şarjda değilken `power-profiles-daemon`'dan **Güç Tasarrufu profili istenir** (`HoldProfile`). Bu bir "tutma"dır: bıraktığında daemon kendiliğinden önceki profile döner, eklentinin geri yüklenecek bir durum tutması gerekmez. Şarja takınca, eklenti kapanınca ya da süreç ölünce bırakılır. Profili kendin değiştirirsen daemon tutmayı bırakır ve eklenti bir sonraki şarja kadar tekrar istemez.

### Disk hızı göstergesi

Diskte yaklaşık 10 sn boyunca (art arda 5 ölçüm) 150 MB/s üstü okuma+yazma görünce sol pill'de küçük bir disk simgesi ve toplam hız (`190 MB/s`) belirir ve island `Büyük dosya işlemi · ↓ 100 MB/s ↑ 90 MB/s` diye kısa süre açılır. Hız 40 MB/s'nin altına inince `Dosya işlemi bitti · 12.4 GB aktarıldı` der. Açık island'ın DISK karosunda da canlı hız görünür. **Yüzde ve kalan süre yoktur:** işletim sistemi işlemin toplam boyutunu bildirmez (Nautilus 50 ilerlemeyi yalnızca kendi penceresinde gösterir, dışarıya sunmaz). USB bellek, SD kart ve NVMe/SATA diskler sayılır; bölümler ve sanal cihazlar (loop, dm, zram) hariç.

### Dil (Türkçe / English)

Arayüz dili cihazın diline göre **değil**, `language` ayarına göre belirlenir (varsayılan `tr`). `damla-config` → Genel → **Dil / Language** ile ya da `damla-config set language en` ile değişir; island'lar ve `damla-config` arayüzü anında yeni dile geçer. Tarih/ay/gün adları ve takvimin hafta başlangıcı da dile bağlıdır (Türkçe: Pazartesi, English: Sunday). Yeni dil eklemek için `lib/i18n.js` içindeki tabloya (İngilizce metin → çeviri) ve `tools/damla-config` içindeki `EN` sözlüğüne bakın.

### Çalışma alanları, ses çıkışı, uyanık tut

- **Çalışma alanları (sol island):** Her çalışma alanı bir kart; içindeki pencereler listelenir. Pencereye tıkla → o pencereye geçer, başlığa tıkla → o çalışma alanına geçer (Activities düğmesinin yerini tutar).
- **Ses çıkışı (sağ island, Ses sayfası: ses satırındaki **›**):** Birden fazla çıkış varsa (hoparlör, kulaklık, Bluetooth, HDMI) listelenir; tıklayınca varsayılan çıkış olur.
- **Uyanık tut (sağ island):** Ekranın kararmasını ve uykuya geçmeyi engeller. Genel'deki şerit düğmesi her tıkta 30 dk → 1 sa → 3 sa → kapatana kadar → kapalı arasında döner; Sistem sayfasında süre doğrudan seçilir. Açıkken panelde küçük bir güneş simgesi görünür. Ekranı kilitlesen de sürer: ekran kararır ama bilgisayar kendiliğinden uykuya geçmez.
- **Disk bildirimi:** "Büyük dosya işlemi" artık yalnızca yaklaşık 10 sn boyunca sürekli ~150 MB/s üstü disk kullanımında çıkar, 2 dakikada en fazla bir kez; biten işlem için de en az 2 GB taşınmış olmalıdır.

### Claude Code kullanımı (orta island)

Orta island'da **CLAUDE** kartı: 5 saatlik oturumda kullanılan token ve oturumun ne zaman sıfırlanacağı. Varsayılan modda veri, bu bilgisayardaki `~/.claude/projects/**/*.jsonl` kayıtlarından **tahmin edilir**: bu modda hiçbir şey internete gönderilmez ve giriş anahtarın okunmaz (anahtar yalnızca aşağıdaki isteğe bağlı gerçek kota açıkken okunur). Anthropic planındaki kalan kotayı yerelde yayımlamadığı için "kalan" bir limite göredir: ayarlardan **Claude token limiti** (bin token) girersen kalan yüzde görünür (örn. `damla-config set claude-token-limit 20000` = 20M). Hesap yalnızca girdi + çıktı + önbellek yazma tokenlarını sayar, önbellek okumayı saymaz; resmî `/usage` ekranıyla birebir aynı değildir (Anthropic limiti farklı ağırlıklarla sayar ve yüzdeyi yerelde yayımlamaz).

**Gerçek kota (isteğe bağlı, varsayılan KAPALI):** `claude-real-usage` açıksa kart, Claude Code'un `/usage` ekranındaki rakamların aynısını gösterir: **5 saat** ve **haftalık** (varsa model bazlı haftalık) satırları; her satırda turuncu çubuk, yüzde ve sıfırlanma (`4,7 sa (Per 01:30)`). Bunun için Claude Code'un `~/.claude/.credentials.json` dosyasındaki giriş anahtarı **yalnızca okunur** ve yalnızca `api.anthropic.com`'a gönderilir (yenilenmez, değiştirilmez, kaydedilmez, loglanmaz); aralık en az 1 dakikadır, island açıkken 3 dakikada bir güncellenir. Ayarlar penceresinde açarken ne okunduğunu söyleyen bir **onay penceresi** çıkar. Kapanma kuralları:

- Giriş dosyası yoksa/okunamıyorsa ya da Anthropic **401/403** derse özellik hemen kapanır (`claude-real-usage` yeniden `false` olur, sessizce).
- Ağ/sunucu (5xx, zaman aşımı) hatalarında art arda **3** başarısızlıktan sonra kapanır; başarılı bir istek sayacı sıfırlar.
- Anahtarın **süresi dolmuşsa** kapanmaz: istek atılmaz, son değerler kalır, dosya sonraki yoklamada yeniden okunur (Claude Code çalışınca yeniler).

Bu adres (`/api/oauth/usage`) **resmî olarak belgelenmemiştir** ve haber verilmeden değişebilir ya da kalkabilir; o durumda özellik yukarıdaki kurallarla kapanır ve kart yerel tahmine döner. Açmak: `damla-config set claude-real-usage true` (onay penceresi yalnızca ayarlar penceresinde çıkar) ya da Ayarlar → Claude.

**Oturum tahmini ve açık ajanlar (üstüne gelince):** Claude kartının üstünde imleci kısa süre (~0,2 sn) tutunca kart **yukarı doğru** uzar ve rengi koyulaşır; imleç çekilince eski haline döner. Yer açmak için üstteki takvim yalnızca bugünün tarihine (`17 Aralık 2026, Perşembe`), bildirim listesi yalnızca sayıya (`3 bildirim`) iner; island'ın boyu değişmez. Takvim ya da bildirimler yoksa (veya ana bölüm dikey düzendeyse) panel eskisi gibi kartın altında açılır. Kartın başlığında ayrıca `2 ajan` rozeti görünür.

Açılan bölüm tek bakışta okunur, yukarıdan aşağı:

- **Tek cevap:** limit sıfırlanmaya kadar yetecek mi? Yetecekse büyük `✓ Yeter` ve altında `sıfırlanmada limitin yaklaşık %63 kadarı dolar`; yetmeyecekse kırmızı `⚠ 14:20 civarı biter` ve `bu hızla; sıfırlanma 16:00`; dolduysa `⚠ Limit doldu`. Limit yoksa `Limit bilinmiyor` ve `sıfırlanmada yaklaşık 9.6M token`. Tahmin son 15 dakikanın hızıdır. Limit `claude-token-limit` ayarından (ya da kalibrasyondan) gelir; o yoksa ve gerçek kota açıksa, kotanın 5 saatlik yüzdesinden hesaplanır.
- **Çubuk:** koyu turuncu kısım şimdiye kadar kullanılan, soluk kısım bu hızla sıfırlanmaya kadar varılacak yer (limitin oranı olarak; limit yoksa tahminin oranı). Limit yetmeyecekse soluk kısım kırmızı. Altındaki küçük etiket iki rengi söyler: `● kullanılan %48  ● tahmin %86` (limit bilinmiyorsa yüzde yerine token).
- **Ajanlar:** yalnızca sayı, `● 2 çalışıyor  ○ 1 bekliyor` (son 30 dakikada hareket eden Claude Code oturumları); hiç yoksa `Son 30 dakikada Claude oturumu yok`.

Tahmin de yerel kayıtlardan hesaplanan bir **tahmindir**; hız birkaç dakikada çok değişebilir.

Her şey yerel oturum kayıtlarından (`~/.claude/projects`, kota için zaten okunan dosyalar) okunur; hiçbir şey dışarı gönderilmez. **Bu bir tahmindir:** Claude Code hangi terminallerin hâlâ açık olduğunu bildirmez; kapatılmış bir oturum son hareketinden 30 dakika sonrasına kadar "boşta" görünür. Bu panelde yalnızca oturum sayıları görünür; proje, komut ve dosya adları, dosya içerikleri ve araç çıktıları gösterilmez. Kapatmak istersen: `damla-config set claude-agents-panel false` ya da Ayarlar → Claude.

**Kalibrasyon (yerel tahmin için):** Claude Code'da `/usage`'ın gösterdiği oturum yüzdesini bir kez gir; limit, yerelde sayılan tokenlarla o yüzde eşleşecek şekilde ayarlanır:

```bash
damla-config claude-calibrate 37      # ya da: Ayarlar penceresi → Özellikler → "Kalibre et"
```

### Arama (Super+R)

**Super+R** orta island'da bir arama kutusu açar: uygulamalar, dosyalar (Dosyalar/Nautilus), ayarlar, hesap makinesi ve arama sağlayıcısı olan diğer uygulamalar — GNOME'un genel bakış aramasının kullandığı aynı sağlayıcılar. Yazdıkça sonuçlar gelir; ↑/↓ (ya da Tab) seçer, Enter açar, Esc ya da tekrar Super+R kapatır. Kısayol `shortcut-search` ayarıyla değiştirilebilir (örn. `damla-config set shortcut-search "['<Super>space']"`).

### Sağ island

Üstte sekme yok. Island açılınca kapalı hapın sağ hizasından sola ve aşağı büyür, üst kenardan omuzlarıyla sarkar (sol island da aynı şekilde sol hizasından); ekran kenarında küçük bir boşluk kalır, fare oraya değince de açık kalır. Ayrıntılar **sayfalarda**: Wi-Fi ve Bluetooth kartlarındaki **›** kendi sayfasını, ses satırındaki **›** Ses'i, pil ve **⏻** Sistem'i, alt satırdaki pano düğmesi (pano geçmişi açıksa) Pano'yu açar. Basılan kutu ya da düğme büyüyerek sayfaya dönüşür; sayfanın başında adı ve onu eski yerine küçülten **‹ Geri** var. Island her açıldığında Genel ekranından başlar. Açık olan kartlar ve düğmeler beyaz görünür.

- **Genel:** ses ve parlaklık kaydırıcıları; Wi-Fi ve Bluetooth büyük kartları (karta tıklamak aç/kapa yapar, **›** o kartın sayfasını açar); tek sırada simge şeridi (Karanlık, Gece ışığı, Rahatsız etme, Güç modu, Uyanık tut; Uçak modu yalnızca GNOME gösterdiğinde); en altta pil ile ekran görüntüsü, ayarlar, kilit ve **⏻**. Pil ve ⏻ Sistem sayfasını açar.
- **Wi-Fi** ve **Bluetooth:** ayrı sayfalar, her birinin başlığında kendi aç/kapa anahtarı: "Bağlı ağ / Diğer ağlar" ve "Bağlı / Cihazlarım" bölümleri, kayıtlı/güvenli/açık ağ bilgisi, bağlanırken dönen gösterge, bağlı Bluetooth cihazında pil yüzdesi, her sayfanın altında "Diğer ayarlar…".
- **Ses:** ses kaydırıcısı, ses çıkışı seçimi ve uygulama başına ses.
- **Sistem:** güç modu (Tasarruf / Dengeli / Performans; power-profiles-daemon yoksa gizli), uyanık tut süresi (Kapalı / 30 dk / 1 sa / 3 sa / Sürekli), pil (yüzde, durum, dolmasına ya da bitmesine kalan süre) ve Uyku / Yeniden başlat / Kapat / Oturumu kapat.

`qs-modules` ayarı hangi bölümlerin ve sayfaların görüneceğini ve Genel'deki sıralarını belirler: `toggles` Genel'deki kartları, Wi-Fi ve Bluetooth sayfalarını, `sliders` kaydırıcıları ve Ses sayfasını, `system` alt satırı ve Sistem sayfasını getirir.

### Claude Code bildirimleri

Claude Code **bir işi bitirince** ya da **senden izin/yanıt beklerken** orta island bildirim gibi büyür; kenarında **turuncu, dalgalı, hareketli bir çizgi** döner (beklerken daha hızlı). Claude'un çalıştığı pencere (VS Code / terminal) zaten öndeyse ya da Rahatsız Etme açıksa gösterilmez. Tam ekranda gelenlerin sonuncusu tam ekrandan çıkınca gösterilir. Tıklayınca o pencere öne gelir, sağ tık kapatır.

**Claude damlaları:** Claude'a bir mesaj gönderdiğinde orta haptan bir **damla** uzayıp kopar ve hapın sağında durur; her oturum bir damladır. Yeni oturumun proje adı 3 saniye hapta görünür.

- **Soluk, nefes alan damla** (yavaşça parlayıp sönüyor): çalışıyor. **Turuncu, sarkan, sabit damla:** seni bekliyor. İzni island'dan verince (ya da reddedince), Claude'un penceresine geçince veya yeni mesaj gönderince yine soluklaşır.
- **Bitince** damla hapa geri akar, ardından "Claude bitti" bildirimi açılır.
- **Esc ile durdurursan**, terminali kapatırsan ya da Claude bir API hatasıyla durursa damla birkaç saniye içinde sessizce hapa döner; bildirim çıkmaz.
- En yeni oturum hapa en yakındır. En fazla 5 damla çizilir, fazlası `+2` diye yazılır; bekleyenler önceliklidir. Island açıkken damlalar gizlenir.
- GNOME'da animasyonlar kapalıysa damlalar yerinde belirir ve kaybolur, nefes almaz.
- **Sınır:** Claude Code terminalde verdiğin izni bildirmez. Claude'un penceresi bulunamazsa (ya da aynı terminalin birden çok penceresi varsa ve hiçbirinin başlığında proje adı yoksa) damla, iş bitene ya da yeni mesaj gönderene kadar turuncu kalır. Claude'un işlemi ve kayıtları bulunamazsa durduğu anlaşılamaz; 30 dakika hareket görülmeyen oturumun damlası silinir (uzun süren bir komut hareket sayılır). Bir ayar değişince island yeniden kurulur ve damlalar sıfırlanır.

Bir kez kurulum (Claude Code'un kendi hook özelliğini kullanır, `~/.claude/settings.json`'a dört girdi ekler, önce yedek alır):

```bash
ln -sfn "$PWD/tools/damla-claude-hook" ~/.local/bin/damla-claude-hook   # install.sh bunu zaten yapar
damla-config claude-hooks install    # kaldırmak: damla-config claude-hooks remove · durum: status
```

Akış: Claude Code → `tools/damla-claude-hook` → yerel D-Bus (`/org/gnome/Shell/Extensions/Damla`) → island. İnternete hiçbir şey gitmez. Bildirimlerde betik Claude'u bekletmez. Yalnızca bir izin isteği island'da gösterilirse (izin düğmeleri açıkken) cevabını en fazla 50 saniye bekler; cevap gelmezse Claude Code normal izin penceresini açar. Kapatmak için ayar: `claude-notify`.

### Claude kota uyarısı

`claude-real-usage` açıkken arka planda 5 dakikada bir kota okunur; 5 saatlik ya da haftalık kullanım **%80** ve **%95**'i geçince island bir kez uyarır (`Claude · 5 saatlik limit %83 · 4,7 sa sonra sıfırlanır · Haftalık %44`), pencere sıfırlanana kadar aynı eşik tekrarlanmaz. Kabuk açılırken zaten geçilmiş bir eşik için uyarı çıkmaz. Rahatsız Etme açıkken gösterilmez. Ayar: `claude-quota-alerts`.

### Claude izin düğmeleri (İzin ver / Reddet)

Claude Code bir araç için izin isterken (örn. `Bash: git push origin main`) island'da komut özetiyle birlikte **Reddet / İzin ver** düğmeleri çıkar. Claude Code'un `PermissionRequest` hook'unu kullanır.

Güvenlik tasarımı:
- Ayar **varsayılan kapalı** (`claude-permission-buttons`); `damla-config claude-hooks install` ek olarak bu hook'u da kurar.
- **Hiçbir şey kendiliğinden onaylanmaz.** İzin yalnızca düğmeye fare tıklamasıyla verilir (Enter/klavye yok). Cevap vermezsen, island kapanırsa, zaman aşımına uğrarsa, eklenti kapalıysa ya da hata olursa hook hiçbir şey yazmaz ve Claude Code **normal izin penceresini** gösterir (test: `tests/claudepermission.test.py`).
- Claude'un penceresine zaten bakıyorsan ya da Rahatsız Etme açıksa düğmeler çıkmaz; normal pencere gelir.
- **Göremediğin şeye izin verilmez.** Island'da düğmeler yalnızca isteğin tamamı gösterilebiliyorsa çıkar: Bash komutu 120 karakterden uzunsa, birden çok satırsa, art arda boşluk, sekme ya da görünmeyen/yön değiştiren karakter içeriyorsa, içinde maskelenen bir sır varsa (maske `$(…)` gibi çalışan bir parçayı gizleyebilir), sandbox kapatılarak çalışacaksa ya da araç özetlenemiyorsa (MCP araçları, Task, Glob…) island'a hiç sorulmaz, karar Claude Code'un kendi penceresinde verilir ("Claude izin istiyor" bildirimi yine gelir). Gösterilen komut tek satıra kısaltılmaz, satırlara sarılarak tamamı görünür.
- Edit / Write gibi dosyaya yazan araçlar island'da sorulmaz: içerik oraya sığmaz, karar Claude Code'un penceresinde verilir.
- Birden çok istek sırayla gösterilir; ekrandakinin arkasında en fazla 8 istek bekler, fazlası Claude Code'un penceresine gider.
- Başka bir yerel süreç D-Bus'a sahte istek gönderebilir ama **izin veremez**: onay yalnızca bekleyen hook çağrısına, tıklamayla döner.

Kurulum: `damla-config claude-hooks install` ve `damla-config set claude-permission-buttons true`.

### Uygulama başına ses

Sağ island'ın **Ses** sayfasında (ses satırındaki **›**), ses çalan her uygulama (tarayıcı, Spotify, Discord...) için ayrı kaydırıcı; simgeye tıklayınca o uygulama sessize alınır. Ses çalan uygulama yoksa bu bölüm görünmez.

### Pil simgesi

Bilgisayar prizdeyken pil simgesi yeşil ve şimşekli olur — şarj sınırı (örn. ASUS %80) yüzünden pil "şarj olmuyor" görünse bile; sistem satırında "prizde" yazar.

### Temalar

`damla-config` → Görünüm → **Renk teması**: Mürekkep (siyah, varsayılan), Gece mavisi, Gün batımı, Orman, Gül. Tema island'ın zeminini, alt kenarındaki ışığı (üstüne gelince parlar) ve varsayılan vurgu rengini birlikte değiştirir. **Vurgu rengini** ayrıca elle seçersen o, temanın rengini ezer; "tema rengi" seçeneği temanınkine döner. Müzik çalarken bu ışık albüm renginde yanar.

### Eski ayarların taşınması

Daha önce `damla-config` ile kaydedilmiş `center-modules` / `center-compact-modules` listeleri varsayılanı ezdiği için, eklenti ilk açılışında `cpu, ram, temp, net, battery` kimliklerini bu listelerden **sol island'ın listelerine taşır** (sıran ve seçimlerin korunur), sonra `layout-version`'ı günceller. Yeni modüller (GPU, disk, grafik, süreçler) sol island'a eklenir.

### Grafikler

`lib/history.js` zaman damgalı örnekleri tutar, `lib/graph.js` onları Cairo ile çizer. CPU, RAM ve ağ modülleri island kapalıyken de örnek toplar (yalnızca birkaç dosya okuması), böylece grafik açılınca zaten dolu gelir. Çizim yalnızca island açıkken yapılır. Süreç listesi `/proc/<pid>/stat` dosyalarını yalnızca island açıkken, asenkron ve 24'erli gruplar halinde okur; aynı adlı süreçler (bir tarayıcının onlarca süreci) tek satırda toplanır.

### Akıcılık

Animasyon sırasında hiçbir içerik yeniden yerleşmez:

- **Hareket eden tek parça:** Yalnızca içi boş siyah arka plan (`bg`) büyüyüp küçülür.
- **İçerik:** Saat, karolar, OSD ve bildirim zaten son konumlarında durur; yalnızca solup belirir ve `bg`'nin dikdörtgenine göre kırpılır.
- **Fare alanı (hitbox):** Bir açılma/kapanmada yalnızca 1 kez boyut değiştirir. Önceden her karede değişiyordu ve shell her karede input bölgesini yeniden hesaplıyordu.
- **Köşeler:** Yarıçap her karede `min(26 px, yükseklik/2, genişlik/2)` olarak hesaplanır, omuz yüksekliğin 0,4'ünü geçmez, bu yüzden köşeler hiçbir karede bozulmaz.
- **Gölge yok:** Island'ların arkasında gölge yok (hem görünüm hem performans için).
- **Çubuklar:** Seviye çubukları genişlik yerine `scale_x` ile anime edilir.
- **Veri yenileme:** Kapalıyken yalnızca panelde görünen modüller yenilenir. Açılınca veri yenilemesi animasyon bitince yapılır.
- **Hover histerezisi (titreme önleme):** İmleç adanın üstünde en az 60 ms durmalı (üstünden geçip gitmek hiçbir şey açmaz). Kapanma başladıktan sonra küçülen menü alanına geri girmek adayı yeniden açmaz; yalnızca hapın kendisine yeni bir giriş açar (o zaman beklemeden). Açık ada kenarının 8 px dışına kadar hover sayılır (görünmez bir pay). Yeni açılan ada 250 ms'den önce kapanmaz; kenarda titreyen el (kısa sürede tekrar çıkış) kapanma bekleyişini en çok 3 katına uzatır. Senaryolar: `tests/headless-hover.sh`.
- **Animasyon tablosu:** Tüm süreler ve easing'ler `lib/constants.js` içindeki tek tabloda (belirme, kaybolma, kayma, pop, süzülme, renk...); aynı türdeki animasyonlar aynı değeri kullanır.
- **Görünmeyen çizilmez:** Gizli bir karodaki metin/çubuk güncellenmez (görününce en yeni değer yazılır); görünmeyen equalizer durur. Claude damlaları hareket ederken her karede, çalışan damla dururken nefes alsın diye saniyede yaklaşık 5 kez çizilir; yalnızca bekleyen damla varsa, island açıkken ya da animasyonlar kapalıyken çizim yoktur.

### Ayar değişince

Eklenti GSettings'i dinler. Bir ayar değişince 150 ms bekler, island'ları sızıntısız biçimde yıkıp yeniden kurar.

## Klasör yapısı

```
install.sh                 # kurulum
tools/damla-config            # terminal arayüzü + CLI (Python, curses; ek bağımlılık yok)
damla@10sinan.github.io/
├── metadata.json
├── prefs.js               # GNOME Uzantılar uygulamasındaki ayar penceresi (Adwaita)
├── extension.js           # ayarları okur, island'ları kurar, değişince yeniden kurar
├── stylesheet.css
├── schemas/               # GSettings şeması (install.sh derler)
├── lib/
│   ├── island.js          # bir island: aktörler, konum, morph animasyonu, etkinlikler, hover/tık, polling
│   ├── panelSlot.js       # panel düğmesini gizler, yerini ayırır, menüsüne erişim
│   ├── glass.js           # liquid glass: canlı kopya + GLSL shader
│   ├── spring.js themes.js color.js  # yay fiziği, renk temaları, kapaktan renk çıkarma
│   ├── osd.js             # ses/parlaklık OSD'sini island'a yönlendirir
│   ├── notifications.js   # bildirim önizleme (GNOME balonu ekran dışına alınır)
│   ├── events.js          # olay göstergeleri (şarj, pil, Wi-Fi, Bluetooth, mikrofon/kamera)
│   ├── meeting.js caffeine.js        # toplantı modu, uyanık tut
│   ├── powerPolicy.js powerProfiles.js  # otomatik güç tasarrufu, güç modları
│   ├── claudeUsage.js claudeAgents.js claudeScan.js  # yerel oturum kayıtlarından kullanım ve ajanlar
│   ├── claudeBridge.js claudeNotifier.js  # hook'un D-Bus nesnesi, bildirimler ve izin düğmeleri
│   ├── liquid.js liquidLayer.js  # hapı dolduran sıvı: seviye ve çalkalanma (saf mantık) ve Cairo çizimi
│   ├── drops.js dropLayer.js  # Claude damlaları: oturumlar, sıra, hareket (saf mantık) ve Cairo çizimi
│   ├── claudeWatch.js      # damlası olan oturum hâlâ çalışıyor mu (işlem + kaydın sonu; Esc, kapanan terminal)
│   ├── claudeRealQuota.js # gerçek Claude kotası: tek yalıtılmış servis (kapanma kuralları)
│   ├── claudeFetch.js claudeQuota.js claudeQuotaWatch.js  # kota isteği, yanıtı ayrıştırma, %80/%95 uyarısı
│   ├── qsPages.js qsTabs.js qsGrow.js  # sağ island sayfaları: hangisi açık, başlıklar, büyüme hesabı
│   ├── artFetch.js poster.js  # kapak adresi kontrolleri, müzik kartının zemini ve kapağı
│   ├── history.js graph.js diskio.js  # canlı grafikler için örnek tamponu + Cairo çizimi, disk hızı
│   ├── clipboardStore.js  # pano geçmişi (bellekte), clipList.js: liste mantığı
│   ├── topPanel.js        # Üst paneli gizle: paneli görünmez yapar, yerini pencerelere bırakır
│   ├── edgePick.js edgeReveal.js  # Island'ları gizle: hangi hap çıkar (saf mantık), fareyi izleyen
│   ├── glyphs.js          # sağ ikon satırının Cairo ile çizilmiş ikonları (glyphLogic.js: seviye/renk kararları)
│   ├── wave.js            # Claude bildirimindeki dalgalı çizginin geometrisi
│   ├── settings.js        # GSettings → config
│   ├── i18n.js            # arayüz metinleri (Türkçe sözlük)
│   ├── disposer.js        # sinyal / timeout / cancellable temizliği
│   ├── proc.js            # async dosya okuma + parser'lar
│   ├── widgets.js         # Meter / LevelBar
│   └── constants.js
└── modules/
    ├── base.js            # IslandModule sözleşmesi
    ├── index.js           # kayıtlar: CENTER_MODULES, QS_MODULES
    ├── clock.js music.js calendar.js notificationList.js claude.js search.js cpu.js ram.js temp.js net.js battery.js
    ├── stats/ workspaces.js graph.js gpu.js disk.js procs.js
    └── qs/ status.js sliders.js toggles.js system.js audio.js mixer.js clipboard.js tabs.js
tests/
├── proc.test.js           # parser + canlı /proc okuma (gjs)
├── color.test.js          # renk çıkarma + palet testleri (gjs)
├── history.test.js        # grafik örnek tamponu testleri (gjs)
├── diskio.test.js         # disk hızı ölçer testleri (gjs)
├── glyphs.test.js         # ikon seviye/renk kararları testleri (gjs)
├── cliplist.test.js       # pano geçmişi listesi testleri (gjs)
├── i18n.test.js           # dil katmanı testleri (gjs)
├── spring.test.js         # yay fiziği testleri (gjs)
├── claudeusage.test.js    # Claude kullanım hesabı testleri (gjs)
├── claudeagents.test.js   # açık ajanlar: kayıt satırı ayrıştırma, durum, sıralama (gjs)
├── claudequota.test.js    # Anthropic kota yanıtı ayrıştırma testleri (gjs)
├── claudeRealQuota.test.js  # gerçek kota servisinin kendini kapatma kuralları (gjs)
├── claudebridge.test.js   # hook köprüsü testleri (gjs)
├── claudewatch.test.js    # damlası olan oturum çalışıyor mu: Esc, API hatası, kapanan işlem (gjs)
├── wave.test.js           # dalgalı çizgi geometrisi testleri (gjs)
├── liquid.test.js         # hapı dolduran sıvı: seviye, çalkalanma, durulma (gjs)
├── drops.test.js          # Claude damlaları: oturum durumları, sıra, hareket (gjs)
├── edgepick.test.js       # gizliyken fareye en yakın hapın seçimi (gjs)
├── poster.test.js         # müzik kartının zemini ve kapağı (gjs)
├── qstabs.test.js         # sağ island sayfaları: başlıklar, pil süresi, büyüme (gjs)
├── artfetch.test.js       # kapak adresi kontrolleri + boyut sınırı (gjs)
├── claudehook.test.py     # Claude Code hook betiği testleri
├── claudepermission.test.py  # izin hook'u: allow/deny/ask yolları
├── diconfig.test.py       # claude-hooks: settings.json izinlerinin korunması
├── fake-player.py         # testlerde kullanılan sahte MPRIS oynatıcı
├── fake-session-manager.py  # testlerde kullanılan sahte SessionManager (uyanık tut)
├── ctl-player.py          # testin komutla yönettiği sahte oynatıcı (birden çok çalışabilir)
├── music-players-body.sh  # müzik kartı: birden çok, takılan ve kural dışı oynatıcı, hızlı atlama, dönen kapak (BODY=tests/music-players-body.sh)
├── tui.test.py            # damla-config'i sahte terminalde tuşlarla sürer
├── ci.sh                  # hızlı testlerin hepsi (şema, gjs, Python); CI da bunu çalıştırır
├── check.sh               # headless gövdelerinin kullandığı expect / fail yardımcıları
├── headless-smoke.sh      # izole headless shell başlatır
├── smoke-body.sh          # o shell içinde çalışan kontroller
├── glass-body.sh          # liquid glass kontrolleri: canlı ayarlar, önizleme; MEASURE=1 ile CPU ölçümü (BODY=tests/glass-body.sh tests/headless-smoke.sh)
├── qs-grow-body.sh        # hızlı ayarlar sayfalarının karttan büyümesi (BODY=tests/qs-grow-body.sh)
├── auto-hide-body.sh      # Island'ları gizle: sanal fareyle belirme, açılma, gizlenme (BODY=tests/auto-hide-body.sh)
├── drops-body.sh          # Claude damlaları: doğma, bekleme, bitiş, Esc, nefes, izin, müzik, cam (BODY=tests/drops-body.sh)
├── awake-lock-body.sh     # "uyanık tut" ekran kilidinde sürüyor (BODY=tests/awake-lock-body.sh)
└── bms-body.sh            # Blur my Shell uyumu: island açılınca panel değişmemeli (EXTRA_EXT=blur-my-shell@aunetx)
```

## Yeni modül ekleme (örn. hava durumu, takvim etkinlikleri)

1. `modules/foo.js` dosyasını oluştur:

```js
import {IslandModule} from './base.js';
import {Meter} from '../lib/widgets.js';

export default class FooModule extends IslandModule {
    static id = 'foo';

    async init() {}           // isteğe bağlı: kaynak yoksa this.available = false

    buildCompact() {          // isteğe bağlı: panelde görünüm
        this._compact = new Meter({accent: this.accent, title: 'FOO', compact: true});
        return this._compact.actor;
    }

    buildExpanded() {         // açılınca karo
        this._tile = new Meter({accent: this.accent, title: 'FOO'});
        return this._tile.actor;
    }

    async tick() {            // 1-2 sn'de bir; I/O'yu async yap, this.cancellable'ı geçir
        this._compact?.update('42', 0.42);
        this._tile?.update('42', 0.42, 'ok', 'alt metin');
    }

    destroy() {               // kendi sinyallerini kopar; aktörler island ile yok olur
        this._compact = this._tile = null;
        super.destroy();
    }
}
```

2. `modules/index.js` içinde `CENTER_MODULES` ya da `QS_MODULES` haritasına `foo: FooModule` ekle.
3. Modülü listeye ekle: `damla-config set center-modules cpu,ram,foo`. TUI'de görünmesi için
   `tools/damla-config` içindeki `CENTER_ALL` / `QS_ALL` listelerine ve `MODULE_NAMES`'e ekle.

## Test

```bash
tests/ci.sh                       # hızlı testlerin hepsi; tek tek: gjs -m tests/proc.test.js
tests/headless-smoke.sh 10 /tmp/di-shots
tests/headless-quota-failure.sh   # gerçek kota: kötü giriş durumunda kendini kapatır
```

`headless-smoke.sh`, ayrı bir D-Bus, geçici bir dconf ve yalnızca bu eklentiyle headless bir
`gnome-shell` başlatır. Gerçek oturumuna dokunmaz. Kontrol ettikleri:

- iki island'ın panel yuvalarına oturması
- anında açılma ve ~150 ms'de kapanma
- akıcılık: bir açılma/kapanmada fare alanının 1 kez boyut değiştirmesi, kompakt satırın hiç yeniden yerleşmemesi
- köşe yarıçapının hiçbir karede yüksekliğin yarısını aşmaması
- açıkken büyük saatin en üstte olması
- OSD'nin island'da olması, yerinde güncellenmesi, Caps Lock gibilerinin GNOME'da kalması
- bildirim önizlemesinin gösterilmesi ve süresinde kapanması
- üç island'ın yuvalara oturması (Activities dahil), eski ayarların taşınması, sol island grafikleri / süreç listesi / GPU / disk
- sağ ikon satırı (aynı boyutlu ikonlar), olay göstergeleri (şarj, pil, Wi-Fi, Bluetooth, mikrofon/kamera), aynı olayın birleştirilmesi
- OSD ve bildirimin arka arkaya iki kez doğru görünmesi
- kaynak uyarıları (eşik, yeniden kurulma, sessiz başlangıç), Super+S ile açma/kapama ve modal yakalamanın bırakılması, ekran görüntüsü önizlemesi
- müzik: oynatıcının bulunması, kapaktan renk, Next / PlayPause / konum atlama, şarkı değişince önizleme, oynatıcı kapanınca pill'in eski haline dönmesi (sahte MPRIS oynatıcıyla)
- tıklamanın kalkması; orta panelde takvim + bildirim listesi; sağ panelde sayfalar (Wi-Fi, Bluetooth, Ses, Sistem, Pano; ‹ Geri), beyaz açık kartlar, üst kenardan sarkma, simge şeridi, kaydırıcılar
- kaydırıcı sürüklenirken island'ın açık kalması
- özellikler kapatılınca ve `disable` sonrasında GNOME'un kendi OSD'sine ve bildirim balonuna dönülmesi

Test, Wi-Fi, Bluetooth, güç modu ve ses gibi **gerçek sistem servislerini yalnızca okur**, değiştirmez.
- canlı ayar değişikliği
- 10 kez kapatıp açmadan sonra aktör sayısının sabit kalması
- `disable` sonrasında panelin eski haline dönmesi
- log'da `JS ERROR` / `CRITICAL` olmaması


### README görselleri

`docs/img` altındaki görseller ve demo GIF'i tek komutla yeniden üretilir (GNOME'un Amber duvar kâğıdı, betikteki `LOOK` görünümü, sahte müzik çalar, uydurma bildirimler ve iki sahte Claude oturumu):

```bash
BODY=tests/docs-shots-body.sh tests/headless-smoke.sh 1 /tmp/shots
cp /tmp/shots/*.png docs/img/
tools/docs-gif.sh /tmp/shots          # docs/img/demo.gif
```

Headless shell bu bilgisayarın NetworkManager'ını kullandığı için betik, kayıtlı ve görünen bütün ağ adlarını görüntü almadan önce "Home Wi-Fi" ile değiştirir. Sol island'daki program adları da sabit, uydurma adlarla değiştirilir; Bluetooth cihazları hiç gösterilmez. Gerçek bir ağ ya da program adı görünür kalırsa durur.

## Loglar

```bash
journalctl -b -o cat /usr/bin/gnome-shell | grep -E "damla|JS ERROR"
gnome-extensions info damla@10sinan.github.io
```

Satırlar `[damla] [center]` ya da `[damla] [qs]` önekiyle gelir.
`module brightness not available` gibi satırlar hata değildir; bu sistemde o kaynak olmadığı anlamına gelir.

## Diğer eklentilerle uyum

- **dash-to-dock** altta, **custom-hot-corners** köşelerde, **ddterm** solda: çakışmazlar.
- **blur-my-shell** paneli bulanıklaştırır. Island'lar kendi siyah haplarıdır, panel stiline dokunmazlar.
- **Vitals** (sol) ve **netspeedsimplified** panel göstergeleridir. Yuvalar island genişliğinde ayrıldığı için
  island'ların altına girmezler.
- **appindicator** ikonları Quick Settings'in solunda durur. Sağ island'ın içine alınmazlar, yanında kalırlar.
- **dynamic-music-pill** dock'ta durur. Island'ın müzik kartıyla birbirini etkilemez.
- **[Lokscrn](https://github.com/10sinan/lokscrn)** kilit ekranıdır; orta island'dan başlar. Kilitlenmeden hemen önce Damla'nın
  `extension.js` içindeki `lockScreenStyle()` metodundan vurgu rengini ve dili alır (Lokscrn 0.2.0 ve sonrası). Orta island'ı
  `di-hitbox-center`, `di-island-center` ve `di-clock` stil sınıflarıyla bulur; bu adları değiştirme (`tests/smoke-body.sh`
  denetler). Ayarlar → Genel → *Kilit ekranı* satırı Lokscrn'in ayarlarını, kurulu değilse GitHub sayfasını açar.

## GNOME 50 notları

- `addTopChrome()` yalnızca `trackFullscreen` ve `affectsStruts` alır. `affectsInputRegion` verilirse
  eklenti `Unrecognized parameter` hatasıyla ERROR durumuna düşer.
- `St.BoxLayout` için `vertical` yerine `orientation: Clutter.Orientation.VERTICAL` kullanılır.
- `--nested` yerine `--devkit` var (Fedora: `sudo dnf install mutter-devkit`).

## Lisans

GPL-3.0 — ayrıntılar için [LICENSE](../LICENSE) dosyasına bakın.
