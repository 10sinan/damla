# Değişiklik günlüğü

Biçim [Keep a Changelog](https://keepachangelog.com/) tarzındadır.

## Yayımlanmamış

### Değişenler

- **Ses, parlaklık ve şarj: hap sıvıyla doluyor.** İnce çubuk yerine orta hapın içi soldan seviyeye kadar doluyor; seviye değişince sıvı oraya akıyor, çalkalanıp duruluyor. Şarj takılınca pil yüzdesine kadar yeşil dolup birkaç kabarcık çıkarıyor. Renk, vurgu renginin beyaz yazı okunacak kadar koyulaştırılmış hali; %100'ün üstündeki ses turuncu. Sıvı durulunca çizim bitiyor; animasyonlar kapalıyken doğrudan seviyede ve düz duruyor. Yeni ayar yok. Headless ölçümde ses tuşu basılıyken yük bir çekirdeğin yaklaşık %11'i, eski çubukta %9'du (yazılımla çizim, tek 6 sn'lik ölçüm). Kontrol: `tests/liquid.test.js`, `tests/color.test.js`, `tests/headless-smoke.sh` "OSD" ve "event indicators", `BODY=tests/glass-body.sh tests/headless-smoke.sh 1`; gerçek oturumda denendi.

- **Şarkı değiştirme düğmelerine basınca ikon yaylanıyor.** Önceki/sonraki ikonu bastığın yöne fırlıyor, geri salınıp yerine oturuyor (yaklaşık yarım saniye). Kapağın ve yazıların kayması aynı. Yeni ayar yok. Kontrol: `tests/smoke-body.sh` "music" (iki yön, art arda tıklama); gerçek oturumda denenmedi.
- **Şarkı değişince kapak kart gibi dönüyor.** Müzik kartındaki kapak bastığın yöne döner, arkasından yeni kapak çıkar (yaklaşık yarım saniye). Haptaki ve "şimdi çalıyor" önizlemesindeki küçük kapaklar eskisi gibi yumuşakça değişiyor. Yeni ayar yok. Kontrol: `tests/music-players-body.sh` "the cover turns over"; gerçek oturumda denenmedi.

### Düzeltmeler

- **Gelen bildirim açık orta island'ı kapatmıyor.** Takvime ya da müzik kartına bakarken bildirim gelince panel imlecin altından küçülüp kapanıyordu. Artık açık kalıyor: bildirim hemen listeye düşüyor, önizlemesi (birden çoksa sonuncusu) island kapanınca çıkıyor. Kritik bildirim eskisi gibi hemen gösteriliyor. Kontrol: `tests/smoke-body.sh` "notifications while the centre island is open" ve sanal fareyle (headless GNOME Shell 50.1); gerçek oturumda denenmedi.
- **Müzik kartı doğru oynatıcıda kalıyor.** Şarkıyı duraklatınca kart, arada kısa süre oynamış başka bir videoya geçmiyor; iki oynatıcı birden çalarken aralarında gidip gelmiyor; şarkı arasındaki boşlukta duraklatılmış başka bir oynatıcıya atlamıyor. Düğmeler de artık yanlış oynatıcıya gitmiyor.
- **Kapak geçişleri:** hızlı atlarken iki önceki kapak ve zemin geri gelmiyor; geçişin ortasında silinen kapaktan sonraki soluk ve küçük kalmıyor; yeni oynatıcı, kapanmış olanın kapağıyla açılmıyor; 16:9 kapaklar (video görselleri) bulanık değil; şarkıyı başa saran "önceki"den sonra geçiş ters yönden gelmiyor.
- **Takılan bir oynatıcı orta island'ı bekletmiyor** (önceden yaklaşık 25 saniye boş kalıyordu).
- **Arama açıkken müzik kartı araya girmiyor**; arama sırasında başlayan ya da kapanan müzik, arama kapanınca doğru görünüyor.
- **Oynatıcı island açıkken kapanınca hap daralıyor.**
- **"Şimdi çalıyor" önizlemesi** ilk şarkıda ve kapak adresi yüklenirken değişince de çıkıyor.
- **İlerleme çubuğu:** parça kimliği kurala uymayan oynatıcılarda da tıklanan yere atlıyor; sonu olmayan yayında saçma süre yerine gizleniyor.

  Müzik düzeltmelerinin hepsi için kontrol: `BODY=tests/music-players-body.sh tests/headless-smoke.sh 1` (sahte oynatıcılarla; her biri düzeltmeden önce hata veriyordu), `tests/music-gap-body.sh`; gerçek oturumda denenmedi.

## 0.6.0 - 2026-12-30

### Eklenenler

- **Claude damlaları: her Claude Code oturumu orta hapın yanında bir damla.** Mesaj gönderince haptan bir damla uzayıp kopuyor ve proje adı 3 saniye görünüyor (hap bu ada göre yumuşakça genişleyip daralıyor, saat ve damlalar kenarlarla birlikte kayıyor); Claude seni beklerken damla turuncu olup sarkıyor; iş bitince hapa geri akıyor ve "Claude bitti" açılıyor. Çalışan damla yavaşça nefes alıyor (parlayıp sönüyor), bekleyen damla sabit duruyor. Esc ile durdurulan, terminali kapatılan ya da API hatasıyla duran oturumun damlası birkaç saniyede sessizce gidiyor; 30 dakikadan uzun süren bir komutun damlası ise kalıyor. Bunun için yalnızca damla varken, 5 saniyede bir `claude` işlemine, oturumun yerel kaydının sonuna ve Claude Code'un yerel durum dosyasına bakılıyor (yalnızca okunuyor). En fazla 5 damla, fazlası `+N`; bekleyenler öncelikli. Hapın içindeki dalganın yerine geçti (oradaki proje adı bir hata yüzünden hiç görünmüyordu). Bildirim, damla hapa ulaşsın diye yaklaşık 0,3 sn sonra açılıyor. Nefes saniyede yaklaşık 5 küçük çizim (12 çizim gerçek oturumda bir çekirdeğin yaklaşık %1,3'ünü harcıyordu); damla yokken, island açıkken, gizliyken ya da animasyonlar kapalıyken çizim yok. Headless ölçümde yükü bir çekirdeğin yaklaşık %0,2'si (yazılımla çizim, 3 × 6 sn). Yeni ayar yok, `claude-notify` yönetiyor. Kontrol: `tests/drops.test.js`, `tests/claudewatch.test.js`, `BODY=tests/drops-body.sh tests/headless-smoke.sh 1`, `tests/headless-smoke.sh` "Claude Code notifications". Gerçek oturumda denendi; sessiz bitiş (Esc) henüz denenmedi. Nefesin yükü gerçek oturumda yaklaşık %0,3 ölçüldü (ekranda başka çizim varken, kesin değil).
- **Kilit ekranıyla bağ: [Lokscrn](https://github.com/10sinan/lokscrn).** Ayrı bir eklenti olan Lokscrn, kilitlenirken Damla'nın vurgu rengini ve dilini alabiliyor (Lokscrn 0.2.0 ve sonrası). Ayarlar → Genel'e *Kilit ekranı* satırı geldi: Lokscrn kuruluysa ayarlarını, değilse GitHub sayfasını açıyor. Damla'nın görünüşü değişmedi, yeni ayar yok. Kontrol: `tests/smoke-body.sh` "what Lokscrn relies on"; Lokscrn'in kendi oturum testleri bu sürümle; satıra tıklama headless'ta Lokscrn kuruluyken. Lokscrn kurulu değilken sayfanın açılması ve gerçek oturum denenmedi.

### Düzeltmeler

- **Tam ekrandayken gelen "Claude bitti" ve "Claude seni bekliyor" kaybolmuyor.** Tam ekranda island gizli olduğu için bu bildirimler hiç çıkmıyordu; biten oturumun damlası da gittiği için iz kalmıyordu. Artık sonuncusu tam ekrandan çıkınca island'da çıkıyor; o oturum yeniden çalışmaya başladıysa, penceresine baktıysan ya da Rahatsız Etme açıksa çıkmıyor. Aynı anda normal bir bildirim de beklediyse o Claude'unkinden sonra gösteriliyor. Kontrol: `tests/smoke-body.sh` "notifications in fullscreen" (headless GNOME Shell 50.1); gerçek oturumda denenmedi.
- **Şarkı değişirken müzik kutusu kaybolup geri gelmiyor.** Chrome yeni şarkıyı parça parça gönderiyor (yeni ad ve eski kapak, sonra yeni kapak iki ayrı dosyada); kapak ve arka plan her seferinde baştan canlanıp soluyordu. Artık bir kez geçiyor. Haptaki kapak da geçişten sonra soluk ve küçük kalmıyor. İki şarkı arasında kısa süre boş bilgi gönderen ya da D-Bus'tan düşen oynatıcılarda kart ve hap gizlenmiyor: önceki şarkı en fazla 2 saniye ekranda kalıyor. Oynatıcı gerçekten kapanınca kutu da bu yüzden 2 saniye sonra gidiyor. Kontrol: `BODY=tests/music-gap-body.sh tests/headless-smoke.sh 1` (düzeltmeden önce üç durumda da hata veriyor; Chrome'un sırası gerçek oturumdan kaydedildi), `tests/poster.test.js`; gerçek oturumda denendi.
- **Tam ekrandayken gelen bildirimler kaybolmuyor.** Tam ekranda island gizli, GNOME'un kendi balonu ise ekran dışında tutuluyordu: kritik bildirimler dahil hiçbiri görünmüyor, tam ekrandan çıkınca da gösterilmiyordu. Artık kritik bildirimi tam ekranda GNOME'un kendi balonu gösteriyor; diğerlerinin sonuncusu tam ekrandan çıkınca island'da çıkıyor (kapatıldıysa ya da Rahatsız Etme açıksa çıkmıyor). Kontrol: `tests/smoke-body.sh` "notifications in fullscreen" (headless GNOME Shell 50.1); gerçek oturumda denenmedi.
- **GNOME'da animasyonlar kapalıyken müzik kartı bozulmuyor, island takılmıyor.** Ekolayzır çubukları bitince kendini yeniden başlatıyor; animasyon kapalıysa hareket anında bittiği için bu sonsuz döngüye giriyor ve günlüğe "too much recursion" yazıyordu: ilk şarkının kapağı ve albüm rengi gelmiyor, duraklatıp devam edince düğme "oynat"ta kalıyor, island her açılışta yaklaşık 150 ms donuyordu. Artık çubuklar farklı boylarda sabit duruyor. Kontrol: headless GNOME Shell 50.1'de animasyon açık ve kapalıyken denendi; `tests/smoke-body.sh` "music with animations off".
- **Gizlilik ve güvenlik metinleri kodla eşleşiyor** (davranış değişmedi). Kılavuz pano geçmişini "varsayılan açık" gösteriyordu, kapalı. Ajan paneli kılavuzda, ayarlar penceresinde, `damla-config`'te ve şemada komut ve dosya adlarını gösteriyor diye anlatılıyordu; yalnızca oturum sayılarını gösteriyor. İzin isteklerinde hız sınırı olmadığı (en fazla 8 istek bekler), hook'un izin isteğinde 50 saniyeye kadar beklediği, dört hook girdisi eklendiği ve giriş anahtarını `lib/claudeFetch.js`'in okuduğu yazıldı. `damla-config`'te ajan paneli ayarının İngilizcesi artık çıkıyor. Kontrol: metinler kodla karşılaştırıldı, `tests/ci.sh`.
- **Fare hızlı ayarların simge şeridindeyken oturum kapanınca günlüğe kritik hatalar düşmüyor.** İpucu yazısı yeni gösterildiyse, bekleyen yerleşimi yok edilmiş etiketi ölçmeye çalışıyordu. Kontrol: headless'ta fare şeritteyken kapatma, önce 5'te 3, düzeltmeden sonra 10'da 0 hata; `tests/headless-smoke.sh` "strip: tooltip".
- **Shell kapanırken ara sıra düşen "already disposed" hatası giderildi.** Veri yenilemesi sürerken Shell kapanırsa, yenileme bitince yok edilmiş hapın genişliği ölçülüyordu. Kontrol: `tests/headless-smoke.sh` "the shell stops while a poll is running" (düzeltmeden önce her seferinde hata veriyor, sonra vermiyor).
- **Hızlı ayarlar kısayolunun adı düzeldi:** ayarlar penceresi, `damla-config` ve kılavuz Super+A diyordu; GNOME 50'nin varsayılanı **Super+S**. Davranış değişmedi: hangi tuş ayarlıysa o çalışıyor. Kontrol: `gsettings` varsayılanı, `tests/ci.sh`.
- **Kılavuz kodla eşleşiyor:** müzik kartının görünümü, disk hızı eşikleri, `damla-config` sekmeleri, varsayılan modül listeleri, `qs-modules` sırası, dosya ağacı ve test komutları güncellendi. Kontrol: kodla karşılaştırıldı.
- **README yeniden düzenlendi:** görseller önde, metin kısa, ayrıntılar açılır bölümlerde. Görseller yeni bir görünümle (Forest teması, cam) yeniden çekildi; bildirim, ses, Claude damlaları ve temalar eklendi. Bluetooth cihaz adları görsellere çıkmıyor. Kontrol: `tests/docs-shots-body.sh`, görsellere elle bakıldı.
- **README görselleri yenilendi** (yeni hızlı ayarlar ve Claude kartı). Betik, çevrede adında emoji olan bir ağ varken duruyordu; düzeltildi. Sol island'daki gerçek program adları artık görsellere çıkmıyor. Kontrol: `tests/docs-shots-body.sh`, görsellere elle bakıldı.

## 0.5.0 - 2026-12-26

### Güvenlik

- **İzin düğmeleri yalnızca isteğin tamamı birebir görünüyorsa çıkıyor.** Maskelenen, çok satırlı, art arda boşluklu, görünmeyen ya da yön değiştiren karakter içeren veya sandbox'ı kapatan komutlar ile dosyaya yazan araçlar (Edit, Write, MultiEdit, NotebookEdit) artık island'da sorulmuyor, Claude Code'un kendi penceresi açılıyor. Kontrol: `tests/claudepermission.test.py`.
- **Hook daha çok sır biçimini maskeliyor:** `curl --user` ve bitişik `-u`, `mysql -p…`, `sshpass -p`, `redis-cli -a`, `redis://:parola@`, `https://belirteç@`, `sk-proj-…`, `npm_…`, `hf_…`, `AIza…`, `sk_live_…`, Slack webhook adresleri, özel anahtar blokları. Kontrol: `tests/claudehook.test.py`.
- **Müzik kapağında piksel sınırı:** boyut, resim açılmadan dosya başlığından okunuyor; 4096 × 4096 pikselden fazlası reddediliyor. Yalnızca PNG, JPEG, GIF ve WebP kapaklar açılıyor. Kontrol: `tests/artfetch.test.js`.

### Değişenler

- **Hızlı ayarlarda detaylar kutucuğun içinden açılıyor:** bir detay düğmesine basınca ilgili kutu yerinden sayfa boyuna büyüyor, diğer bölümler soluyor, detaylar beliriyor; **‹ Geri** aynı kutuyu eski yerine küçültüyor. Wi-Fi ve Bluetooth **›** kendi kartından, ses **›** kaydırıcı kutusundan, pil, **⏻** ve pano kendi düğmesinden büyüyor. Yarıda Geri'ye basılırsa kutu o anki boyundan dönüyor; GNOME'da animasyonlar kapalıysa sayfa anında açılıyor. Ortak Ağ sayfası kalktı: **Wi-Fi ve Bluetooth artık ayrı sayfalar**, aç/kapa anahtarları sayfa başlığında. Sayfa açıkken oturum kapanınca günlüğe düşen "already disposed" hataları da giderildi. Yeni ayar yok. Kontrol: `tests/qstabs.test.js` (zamanlama, yarıda dönüş, renk, kaynak kutu), `BODY=tests/qs-grow-body.sh tests/headless-smoke.sh 1` (her düğmede kutu kendi yerinden başlıyor ve aynı yere dönüyor ±2 px, ara boylar, açık sayfanın sonradan uzaması, hızlı aç/kapa, yarıda kapanma, yeniden kurulum ve oturum kapanışı), `tests/headless-smoke.sh` "QS panel" / "QS pages". Gerçek oturumda henüz denenmedi.
- **Hızlı ayarlar (sağ island) yeni düzende; yan islandlar köşeye yapışıyor.** Genel sayfasında ses ve parlaklık kaydırıcıları, Wi-Fi ve Bluetooth büyük kartları (karta tıklamak aç/kapa), tek sırada simge şeridi (Karanlık, Gece ışığı, Rahatsız etme, Güç modu, Uyanık tut, gerektiğinde Uçak modu) ve pil ile alt düğmeler (ekran görüntüsü / ayarlar / kilit / ⏻, pano geçmişi açıksa pano) duruyor. Diğer sayfalar kartlardan açılıyor ve başlarında **‹ Geri** ile sayfa adı var: Wi-Fi/Bluetooth **›** kendi sayfası, ses satırındaki **›** Ses (ses çıkışı ve uygulama sesleri; eski açılan bölme kalktı), pil ve ⏻ Sistem, pano düğmesi Pano. Sistem'de güç modu (üç seçenek yan yana), uyanık tut süresi (Kapalı / 30 dk / 1 sa / 3 sa / Sürekli), pil (yeni: dolmasına ya da bitmesine kalan süre) ve Uyku / Yeniden başlat / Kapat / Oturumu kapat var. Island her açıldığında Genel'den başlıyor. Açık Wi-Fi/Bluetooth kartlarının tamamı ve şeritteki açık düğmeler beyaz (vurgu rengi kaydırıcıda, sayfa anahtarlarında ve sayfalardaki etkin satırlarda). Kartlar, simgeler, şerit, kaydırıcılar ve alt düğmeler yaklaşık %20 büyüdü (island ~380 → ~456 px). Sol ve sağ island üzerine gelince açıldığında ekranın üst ve dış kenarına boşluksuz yapışıyor; ekrana değen köşeler düz, yalnızca içe bakan alt köşe yuvarlak (cam görünümünde de: shader köşe başına yarıçap alıyor). Orta island ve kısa bildirimler (ses OSD'si) eskisi gibi. `qs-modules` hangi bölümlerin ve sayfaların görüneceğini ve Genel'deki bölümlerin sırasını belirliyor. Yeni ayar yok. Kontrol: `tests/qstabs.test.js` (sayfa başlıkları, pil süresi, güç modu sırası, uyanık tut adımı, sayfa kaydı), `tests/headless-smoke.sh` "QS panel" (genişlik, açık kart/çip beyaz, kapalı değil, pano düğmesi, Wi-Fi kapalıyken Wi-Fi sayfası), "QS pages" (sekme yok, ‹ Geri, başlık, yeniden açılınca Genel), "side islands stick to the screen" (sağ/sol y 0 ve kenarda, köşeler [0,0,0,r] / [0,0,r,0], orta y 2 ve eşit köşeler, kapanınca eşit), "per-app volume", "clipboard history", `BODY=tests/glass-body.sh tests/headless-smoke.sh`, `tests/headless-hover.sh`; gerçek oturumda denendi. Headless'ta uyanık tut gerçekten başlatılamıyor (SessionManager yok) ve güç modu tıklanmıyor.
- **Claude kartı yukarı doğru ve yumuşak açılıyor, detayı tek bakışta.** Kartın üstüne gelince panel artık kartın altında değil üstünde açılıyor ve kart yukarı uzuyor; island'ın boyu her karede aynı kalıyor. Yer açmak için takvim yalnızca bugünün tarihine, bildirim listesi yalnızca bildirim sayısına iniyor, imleç çekilince geri geliyor. Takvim satırı kısalırken panel aynı süre ve eğriyle uzuyor (260 ms), içerikler solarak değişiyor, kartın turuncusu kayarak koyulaşıyor; kapanırken aynısı tersine, yarıdayken imleç geri gelirse kaldığı yerden devam ediyor. Üç düz yazı satırı ve dikey ajan listesinin yerinde: tek büyük cevap (`✓ Yeter` ya da kırmızı `⚠ 14:20 civarı biter` / `⚠ Limit doldu`, limit yoksa `Limit bilinmiyor`), altında tek kısa satır, kullanılanı ve bu hızla varılacak yeri gösteren tek çubuk (altında `● kullanılan %48  ● tahmin %86` etiketi) ve ajanlar için yalnızca sayı (`● 2 çalışıyor  ○ 1 bekliyor`). Takvim ya da bildirimler yoksa ya da ana bölüm dikey düzendeyse panel eskisi gibi aşağı açılıyor. Yeni ayar yok. Kontrol: `tests/claudeusage.test.js` (`glance`: yeter / biter / doldu / limit yok, çubuk oranları), `tests/claudeagents.test.js` (`countAgents`, sınırsız liste), `tests/headless-smoke.sh` "open agents panel" (açılış ve kapanışta 16 ms'lik karelerde island boyu ±2 px, takvim satırı en az 5 ara yükseklikten geçiyor, kartın alt kenarı sabit, panel sayıların üstünde, takvim ve bildirimler küçülüp geri geliyor, cevap satırı, çubuk etiketi, ajan sayıları, 9 oturumda tek satır, çok küçük limitte kırmızı, içerik panele sığıyor, gerçek işaretçiyle iki kez açılıyor), `BODY=tests/glass-body.sh tests/headless-smoke.sh`; gerçek oturumda denendi.
- **CI:** her PR'da ve `main`'e her push'ta GitHub Actions hızlı testleri Fedora 44 container'ında çalıştırıyor: şema kontrolü, `tests/*.test.js`, Python araç testleri (`tests/ci.sh`; yerelde de aynı komut). Headless GNOME Shell testleri CI'da yok, PR öncesi yerelde çalıştırılıyor. Container'da olmayan donanım kontrolleri (`proc.test.js`: sensör, ağ kartı) ve süreç ağacı kontrolü (`claudehook.test.py`) `CI` ortamında gevşetildi. Kontrol: `tests/ci.sh` Fedora 44 container'ında (podman) geçti.

### Düzeltmeler

- **Claude "çalışıyor" hapı bozuk kalmıyor, "Claude bitti" bildirimi kaybolmuyor.** Bir iş bitip hap solarken (120 ms) yeni bir iş başlarsa eski hapın temizliği yenisininkini siliyordu: hap adsız ve dalgasız kalıyor, o sırada başka bir oturumun bittiği de bildirilmiyordu. Kontrol: `lib/claudeNotifier.js` taklit GNOME modülleriyle Node'da denendi; gerçek oturumda ve headless'ta denenmedi.
- **Arama (Super+R) açıkken bildirim gelince ya da ses tuşuna basınca klavye kilitleniyordu.** Bildirim aramayı kapatıyor ama aramanın klavye yakalaması açık kalıyordu; island'ın dışına tıklamadan pencerelere yazılamıyordu. Artık arama açık kalıyor: bildirim önizlemesi arama kapanınca çıkıyor, ses/parlaklık için o sırada GNOME'un kendi göstergesi görünüyor, Claude izin sorusu Claude Code'un kendi penceresine düşüyor. Kontrol: `lib/island.js` taklit GNOME modülleriyle Node'da denendi; `tests/smoke-body.sh` "notification during a search" headless'ta geçti; ses tuşu denenmedi.
- **Arama (Super+R): hızlı yazıp Enter'a basınca yanlış sonuç açılıyor ya da hiçbir şey olmuyordu.** Enter ekrandaki eski sonucu açıyordu; artık sonuçlar yazılan metne ait değilse aramayı hemen başlatıp gelen ilk sonucu açıyor. Enter'dan sonra yazmaya devam etmek ya da Esc bunu iptal ediyor. Kontrol: `modules/search.js` taklit GNOME modülleriyle Node'da denendi; gerçek oturumda ve headless'ta denenmedi.
- **OSD ya da Claude bildirimi varken gelen bildirim artık kaybolmuyor.** Ses/parlaklık göstergesi, Claude bildirimi veya izin sorusu ekrandayken gelen bildirimin önizlemesi hiç çıkmıyordu (yalnızca listeye düşüyordu); şimdi o kapanınca gösteriliyor. Birden çok bildirim geldiyse sonuncusu çıkar; bu arada kapatılan bildirim ya da açılan Rahatsız Etme'de çıkmaz. Kontrol: `tests/smoke-body.sh` "notification during an OSD" (headless GNOME Shell'de geçti).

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
