// Tiny translation layer. The UI language is a user setting (`language`:
// 'tr' | 'en'); it does NOT follow the device locale. English text is the key,
// so a missing translation falls back to English.
//
//   _('Clear')              -> 'Temizle' (tr) / 'Clear' (en)
//   _f('%s left', 12)       -> '12 left'
//   pct(62)                 -> '%62' (tr) / '62%' (en)

export const LANGUAGES = ['tr', 'en'];
export const DEFAULT_LANGUAGE = 'tr';

const WEEKDAYS = {
    tr: ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'],
    en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
};
// short forms written out: the first letters are ambiguous in Turkish (Pazar / Pazartesi)
const WEEKDAYS_SHORT = {
    tr: ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'],
    en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
};
const WEEKDAYS_MIN = {
    tr: ['Pz', 'Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct'],
    en: ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'],
};
const MONTHS = {
    tr: ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'],
    en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
};

const TR = {
    // events
    'Charging': 'Şarj oluyor',
    'Charger unplugged': 'Şarj kablosu çıkarıldı',
    'Battery low': 'Pil düşük',
    '%s left': '%s kaldı',
    'Connected': 'Bağlandı',
    'Connection lost': 'Bağlantı koptu',
    'No internet': 'İnternet yok',
    'Disconnected': 'Bağlantı kesildi',
    'On': 'Açık',
    'Off': 'Kapalı',
    'Keyboard layout': 'Klavye düzeni',
    'Meeting mode': 'Toplantı modu',
    'Notifications muted': 'Bildirimler susturuldu',
    'Meeting ended': 'Toplantı bitti',
    'Notifications back on': 'Bildirimler yeniden açık',
    'Power saver on': 'Güç tasarrufu açıldı',
    'Power saver off': 'Güç tasarrufu kapandı',
    'Battery %s · screen and CPU throttled': 'Pil %s · ekran ve işlemci kısıldı',
    'Previous profile restored': 'Önceki profile dönüldü',
    'System running hot': 'Sistem ısındı',
    'Low memory': 'Bellek az',
    '%s used': '%s dolu',
    'Disk almost full': 'Disk dolmak üzere',
    '%s used · %s GB free': '%s dolu · %s GB boş',
    'Microphone in use': 'Mikrofon kullanılıyor',
    'An app is listening': 'Bir uygulama dinliyor',
    'Camera in use': 'Kamera kullanılıyor',
    'An app is using the camera': 'Bir uygulama görüntü alıyor',
    // notifications / screenshot
    'Screenshot taken': 'Ekran görüntüsü alındı',
    'Click: open  ·  right click: dismiss': 'Tıkla: aç  ·  sağ tık: kapat',
    'Copied to clipboard · saved to file': 'Panoya kopyalandı · dosyaya kaydedildi',
    'Copied to clipboard': 'Panoya kopyalandı',
    'Notification': 'Bildirim',
    'now': 'şimdi',
    'min': 'dk',
    'h': 'sa',
    'NOTIFICATIONS': 'BİLDİRİMLER',
    'Clear': 'Temizle',
    'No notifications': 'Bildirim yok',
    'No music playing': 'Müzik çalmıyor',
    '+%s more notifications': '+%s bildirim daha',
    '1 notification': '1 bildirim', '%s notifications': '%s bildirim',
    // clipboard
    'CLIPBOARD HISTORY': 'PANO GEÇMİŞİ',
    'Things you copy show up here': 'Kopyaladığın şeyler burada görünür',
    'Image': 'Resim',
    // stats
    'TOP CPU': 'EN ÇOK CPU',
    'TOP MEMORY': 'EN ÇOK BELLEK',
    'NET': 'AĞ',
    'Large file operation': 'Büyük dosya işlemi',
    'File operation done': 'Dosya işlemi bitti',
    '%s transferred': '%s aktarıldı',
    // quick settings
    'Screenshot': 'Ekran görüntüsü',
    'Power': 'Güç',
    'Sleep': 'Uyku',
    'Restart': 'Yeniden başlat',
    'Shut down': 'Kapat',
    'Log out': 'Oturumu kapat',
    'charging': 'şarj oluyor', 'plugged in': 'prizde',
    'full': 'dolu',
    'Saver': 'Tasarruf',
    'Sound': 'Ses', 'System': 'Sistem', 'Clipboard': 'Pano', 'Always': 'Sürekli', 'Back': 'Geri',
    'Full in %s': '%s içinde dolar',
    'POWER MODE': 'GÜÇ MODU', 'KEEP AWAKE': 'UYANIK TUT', 'BATTERY': 'PİL', 'SESSION': 'OTURUM',
    'Balanced': 'Dengeli',
    'Performance': 'Performans',
    'Dark': 'Karanlık',
    'Night light': 'Gece ışığı',
    'Do not disturb': 'Rahatsız etme',
    'Airplane mode': 'Uçak modu',
    'Power mode': 'Güç modu',
    'Not connected': 'Bağlı değil',
    '%s devices': '%s cihaz',
    'Wi-Fi off': 'Wi-Fi kapalı',
    'Bluetooth off': 'Bluetooth kapalı',
    'Wi-Fi networks': 'Wi-Fi ağları',
    'Scanning for networks…': 'Ağ aranıyor…',
    'Connect': 'Bağlan',
    'Bluetooth devices': 'Bluetooth cihazları',
    'No paired devices': 'Eşleşmiş cihaz yok',
    // settings window
    'Cancel': 'Vazgeç', 'Enable': 'Aç',
    'Let Damla use your Claude login?': 'Damla Claude girişini kullansın mı?',
    'To show your real plan quota it reads the login token that Claude Code keeps in ~/.claude/.credentials.json and sends it to api.anthropic.com, and nowhere else, about every 3 minutes. The token is never logged or saved by Damla. If a request fails the feature switches itself off. Turn it on only if you are comfortable with this.':
        'Gerçek kotayı göstermek için Claude Code\'un ~/.claude/.credentials.json dosyasında tuttuğu giriş anahtarını okur ve yaklaşık 3 dakikada bir yalnızca api.anthropic.com\'a gönderir. Anahtar Damla tarafından asla loglanmaz ya da kaydedilmez. Bir istek başarısız olursa özellik kendiliğinden kapanır. Yalnızca bununla rahatsan aç.',
    'General': 'Genel', 'Timing': 'Zamanlama', 'Modules': 'Modüller', 'Islands': 'Island\'lar',
    'Center island': 'Orta island', 'Replaces the panel clock': 'Paneldeki saatin yerine geçer',
    'Left island': 'Sol island', 'Statistics; replaces the Activities button': 'İstatistik; Activities düğmesinin yerine geçer',
    'Right island': 'Sağ island', 'Quick Settings': 'Hızlı Ayarlar', 'Open on hover': 'Üstüne gelince aç',
    'Hide the islands': "Island'ları gizle",
    'The nearest one drops out when the pointer comes to the top edge': 'Fare üst kenara gelince en yakındaki damlayıp görünür',
    'Hide the top panel': 'Üst paneli gizle',
    'Only the islands stay; together with the switch above, windows fill the whole screen':
        'Yalnızca island\'lar kalır; üstteki ayarla birlikte pencereler bütün ekranı kaplar',
    'Super+S opens the right island': 'Super+S sağ island\'ı açsın', 'Look': 'Görünüm', 'Color theme': 'Renk teması',
    'Accent color (#rrggbb, empty = theme color)': 'Vurgu rengi (#rrggbb, boş = tema rengi)',
    'Show seconds on the clock': 'Saatte saniye göster', 'Features': 'Özellikler', 'Clipboard history': 'Pano geçmişi',
    'Last 10 copies, memory only, never written to disk. Off by default: it reads everything you copy (password manager copies are skipped)':
        'Son 10 kopya, yalnızca bellekte, diske yazılmaz. Varsayılan kapalı: kopyaladığın her şeyi okur (parola yöneticisi kopyaları atlanır)',
    'Preview on track change': 'Şarkı değişince önizleme',
    'Volume/brightness indicator in the island': 'Ses/parlaklık göstergesi island\'da',
    'Notification preview': 'Bildirim önizleme', 'Screenshot thumbnail': 'Ekran görüntüsü küçük resmi',
    'Meeting mode (mic/camera → Do Not Disturb)': 'Toplantı modu (mikrofon/kamera → Rahatsız Etme)',
    'Auto Power Saver on low battery': 'Pil azalınca otomatik Güç Tasarrufu',
    'Power saver battery level': 'Güç tasarrufu pil seviyesi', 'Values in milliseconds': 'Değerler milisaniye cinsinden',
    'Open delay': 'Açılma bekleme', 'instant': 'anında', 'Close delay': 'Kapanma bekleme', 'Auto close': 'Kendiliğinden kapanma',
    'never': 'asla', 'Animation speed': 'Animasyon hızı', 'Smaller = faster': 'Küçük = hızlı', 'none': 'animasyonsuz', 'Notification preview time': 'Bildirim önizleme süresi',
    'Refresh (collapsed)': 'Yenileme (kapalıyken)', 'Refresh (expanded)': 'Yenileme (açıkken)', 'Spring effect': 'Yaylanma efekti',
    'solid': 'düz siyah',
    'Shown under the clock': 'Saatin altında açılanlar', 'Statistics (top-left corner)': 'İstatistikler (üst sol köşe)',
    'Panel sections (top to bottom)': 'Panel bölümleri (yukarıdan aşağı)',
    'Events that open the island briefly': 'Island\'ı kısa süre açan olaylar', 'Also show in the panel': 'Panelde de göster',
    'Music player': 'Müzik oynatıcı', 'Calendar': 'Takvim', 'Notification list': 'Bildirim listesi',
    'CPU usage': 'CPU kullanımı', 'RAM usage': 'RAM kullanımı', 'CPU temperature': 'CPU sıcaklığı', 'Network speed': 'Ağ hızı',
    'GPU usage': 'GPU kullanımı', 'Disk usage': 'Disk doluluğu', 'Live graphs (60 s)': 'Canlı grafikler (60 sn)',
    'Top resource-using apps': 'En çok kaynak kullanan uygulamalar', 'Volume + brightness sliders': 'Ses + parlaklık kaydırıcıları',
    'Toggles (Wi-Fi, Bluetooth, ...)': 'Düğmeler (Wi-Fi, Bluetooth, ...)', 'Clipboard history (last 10)': 'Pano geçmişi (son 10)',
    'Battery + system buttons': 'Pil + sistem düğmeleri', 'Charger plugged / unplugged': 'Şarj takıldı / çıkarıldı',
    'Battery low (20%, 10%)': 'Pil düşük (%20, %10)', 'Wi-Fi connected / lost': 'Wi-Fi bağlandı / koptu',
    'Bluetooth device connected / disconnected': 'Bluetooth cihazı bağlandı / ayrıldı',
    'Microphone / camera in use': 'Mikrofon / kamera kullanımda', 'System hot (CPU above 90°C)': 'Sistem ısındı (CPU 90°C üstü)',
    'Low memory (above 90%)': 'Bellek az (%90 üstü)', 'Caps Lock / Num Lock toggled': 'Caps Lock / Num Lock açıldı-kapandı',
    'Keyboard layout changed': 'Klavye dili değişti', 'Meeting mode on / off': 'Toplantı modu açıldı / kapandı',
    'Power saver on / off': 'Güç tasarrufu açıldı / kapandı',
    'A slight bounce when opening': 'Açılırken hafifçe esner',
    'Liquid glass look': 'Liquid glass görünümü',
    'Open island: real glass that bends what is behind its rim; closed: translucent body (overrides the strength above)': 'Açık island: kenarında arkasını büken gerçek cam; kapalıyken yarı saydam gövde (üstteki gücü geçersiz kılar)',
    'Frosted glass': 'Buzlu cam',
    'Liquid glass': 'Liquid glass',
    'The open island becomes a piece of glass that bends what is behind its rim. Changes apply instantly.':
        'Açık island, kenarında arkasını büken bir cam parçasına dönüşür. Değişiklikler anında uygulanır.',
    'Lock screen': 'Kilit ekranı',
    'The centre island on the lock screen; a separate extension': 'Orta island\'ın kilit ekranı; ayrı bir eklenti',
    'Preview': 'Önizle', 'Keeps the centre island open while this window is open': 'Bu pencere açıkken orta island açık kalır',
    'Preset': 'Hazır ayar', 'Custom': 'Özel',
    'Clear glass': 'Berrak', 'Frosted': 'Buzlu', 'Strong': 'Güçlü', 'Subtle': 'Sade',
    'Refraction': 'Kırılma', 'How strongly the rim bends what is behind it; 0 = flat glass': 'Kenarın arkasını ne kadar büktüğü; 0 = düz cam',
    'Rim width': 'Kenar genişliği', 'Width of the curved, light-bending edge': 'Kavisli, ışığı büken kenarın genişliği',
    'Tint': 'Ton', 'How dark the glass is; more tint keeps text readable on bright backgrounds':
        'Camın ne kadar koyu olduğu; daha fazla ton açık renkli arka planlarda yazıyı okunur tutar',
    'Highlight': 'Parlama', 'Light along the bottom edge': 'Alt kenardaki ışık',
    'Color fringe': 'Renk ayrışması', 'Red / blue split where the rim bends the most': 'Kenarın en çok büküldüğü yerde kırmızı / mavi ayrışma',
    'Blur amount': 'Bulanıklık miktarı',
    'Classic glass strength': 'Klasik cam gücü', 'used while Liquid glass is off': 'Liquid glass kapalıyken kullanılır',
    'Needs Liquid glass look: blurs what is seen through the open island': 'Liquid glass görünümü gerekir: açık island\'ın içinden görüneni bulanıklaştırır',
    'Blur while opening/closing': 'Açılıp kapanırken bulanıklık',
    'Content blurs while the island changes shape': 'Island şekil değiştirirken içerik bulanıklaşır',
    'Battery': 'Pil', 'Settings': 'Ayarlar', 'Lock': 'Kilitle',
    // workspaces / audio / keep awake
    'Desktop %s': 'Masaüstü %s', 'No windows': 'Pencere yok', '+%s more windows': '+%s pencere daha',
    'SOUND OUTPUT': 'SES ÇIKIŞI', 'Keep awake': 'Uyanık tut', 'Until turned off': 'Kapatana kadar',
    '%s min left': '%s dk kaldı',
    'Workspaces and windows': 'Çalışma alanları ve pencereler', 'Sound output': 'Ses çıkışı',
    'APP VOLUME': 'UYGULAMA SESİ', 'App volume': 'Uygulama sesi', 'muted': 'sessiz',
    // claude notifications
    'Claude is done': 'Claude bitti', 'Claude needs permission': 'Claude izin istiyor',
    'Claude is waiting for you': 'Claude seni bekliyor', 'wants to use %s': '%s kullanmak istiyor',
    'waiting for your reply': 'yanıtını bekliyor', 'Claude Code notifications': 'Claude Code bildirimleri',
    'When Claude finishes or waits for you (run: damla-config claude-hooks install)': 'Claude bitince ya da seni beklerken (kurulum: damla-config claude-hooks install)',
    'Calibrate: session % shown by /usage': 'Kalibre et: /usage\'daki oturum yüzdesi',
    'Enter a percentage between 1 and 100': '1 ile 100 arasında bir yüzde gir',
    'No active Claude session to calibrate with': 'Kalibrasyon için aktif Claude oturumu yok',
    'Limit set to %s (%s used = %s%)': 'Limit %s olarak ayarlandı (%s kullanılmış = %%s)',
    '5-hour': '5 saat', 'Weekly (all)': 'Haftalık (tümü)', 'Weekly · %s': 'Haftalık · %s',
    '.': ',', '%s d': '%s g', '%s h': '%s sa',
    'Anthropic /usage · now': 'Anthropic /usage · şimdi', 'Anthropic /usage · %s min ago': 'Anthropic /usage · %s dk önce',
    'No Claude Code login found': 'Claude Code girişi bulunamadı',
    'Login expired · opening Claude Code renews it': 'Giriş süresi dolmuş · Claude Code açılınca yenilenir',
    'Anthropic answered %s': 'Anthropic yanıtı: %s', 'Anthropic not reachable': 'Anthropic\'e ulaşılamadı',
    'Claude: real quota from Anthropic': 'Claude: Anthropic\'ten gerçek kota',
    'Same numbers as /usage. Reads Claude Code\'s login token and sends it only to api.anthropic.com': '/usage ile aynı rakamlar. Claude Code giriş anahtarını okur, yalnızca api.anthropic.com\'a gönderir',
    '5-hour limit': '5 saatlik limit', 'Weekly limit': 'Haftalık limit', 'Weekly': 'Haftalık',
    'resets in %s': '%s sonra sıfırlanır',
    'Claude: warn at 80% and 95% of the quota': 'Claude: kotanın %80 ve %95\'inde uyar',
    'Needs the real quota setting above': 'Yukarıdaki gerçek kota ayarı gerekir',
    'Claude wants to use %s': 'Claude %s kullanmak istiyor', 'a tool': 'bir araç',
    'Allow': 'İzin ver', 'Deny': 'Reddet', 'No answer: Claude Code asks as usual': 'Yanıt vermezsen Claude Code her zamanki gibi sorar',
    'Claude: allow / deny permissions from the island': 'Claude: izni island\'dan ver / reddet',
    'Mouse click only. If you do not answer, Claude Code asks as usual': 'Yalnızca fare tıklamasıyla. Yanıt vermezsen Claude Code her zamanki gibi sorar',
    // claude agents panel
    'Claude: session details and agents on hover': 'Claude: üstüne gelince oturum ayrıntıları ve ajanlar',
    'Hover the Claude card to see whether the limit lasts at this pace and how many sessions are working or waiting. Read from the local session logs; no project, command or file names are shown':
        "Claude kartının üstüne gelince limitin bu hızla yetip yetmeyeceği ve kaç oturumun çalıştığı ya da beklediği görünür. Yerel oturum kayıtlarından okunur; proje, komut ve dosya adları gösterilmez",
    '1 agent': '1 ajan', '%s agents': '%s ajan', 'No Claude session in the last 30 min': 'Son 30 dakikada Claude oturumu yok',
    // claude usage
    'Claude Code usage': 'Claude Code kullanımı', 'Claude token limit (K per 5 h)': 'Claude token limiti (5 saatte, bin)',
    '0 = just show the tokens used; set your own limit to see how much is left': '0 = yalnızca kullanılan token; kendi limitini yazarsan kalanı görürsün',
    'Today %s': 'Bugün %s', 'tokens': 'token', 'tokens used': 'token kullanıldı',
    'A new session starts with your next message': 'Yeni oturum bir sonraki mesajınla başlar',
    'Resets %s · %s left': 'Sıfırlanma %s · %s kaldı',
    'The limit is used up': 'Limit doldu', 'Enough': 'Yeter', 'Limit unknown': 'Limit bilinmiyor',
    'Runs out around %s': '%s civarı biter', 'resets at %s': 'sıfırlanma %s',
    'at this pace; resets at %s': 'bu hızla; sıfırlanma %s',
    'about %s of the limit by the reset': 'sıfırlanmada limitin yaklaşık %s kadarı dolar',
    'about %s tokens by the reset': 'sıfırlanmada yaklaşık %s token',
    '%s working': '%s çalışıyor', '%s waiting': '%s bekliyor',
    'used %s': 'kullanılan %s', 'estimate %s': 'tahmin %s',
    '%s h %s min': '%s sa %s dk', '%s min': '%s dk', 'No active session': 'Aktif oturum yok',
    'resets in %s h %s min': '%s sa %s dk sonra sıfırlanır', 'resets in %s min': '%s dk sonra sıfırlanır',
    // wifi / bluetooth pages
    'More settings…': 'Diğer ayarlar…', 'Saved': 'Kayıtlı', 'Secured': 'Güvenli', 'Open network': 'Açık ağ',
    'Connecting…': 'Bağlanıyor…', 'Disconnecting…': 'Bağlantı kesiliyor…', 'CURRENT NETWORK': 'BAĞLI AĞ',
    'OTHER NETWORKS': 'DİĞER AĞLAR', 'CONNECTED': 'BAĞLI', 'MY DEVICES': 'CİHAZLARIM', 'Battery %s': 'Pil %s',
    // search
    'Search apps, files, settings…': 'Uygulama, dosya, ayar ara…', 'Applications': 'Uygulamalar',
    'No results': 'Sonuç yok', 'Searching…': 'Aranıyor…', 'Type to search · Enter opens · Esc closes': 'Yazmaya başla · Enter açar · Esc kapatır',
    // themes
    'Ink': 'Mürekkep',
    'Midnight': 'Gece mavisi',
    'Sunset': 'Gün batımı',
    'Forest': 'Orman',
    'Rose': 'Gül',
};

let _lang = DEFAULT_LANGUAGE;

export function setLanguage(lang) {
    _lang = LANGUAGES.includes(lang) ? lang : DEFAULT_LANGUAGE;
}

export function getLanguage() {
    return _lang;
}

export function _(s) {
    return _lang === 'tr' ? (TR[s] ?? s) : s;
}

/** Translate then fill %s placeholders in order. */
export function _f(s, ...args) {
    let i = 0;
    return _(s).replace(/%s/g, () => String(args[i++] ?? ''));
}

export function pct(n) {
    return _lang === 'tr' ? `%${n}` : `${n}%`;
}

/** Day of week 0 = Sunday. */
export function weekdayName(dow, short = false) {
    const i = ((dow % 7) + 7) % 7;
    return short ? WEEKDAYS_SHORT[_lang][i] : WEEKDAYS[_lang][i];
}

/** Two-letter day name for the calendar header. */
export function weekdayMin(dow) {
    return WEEKDAYS_MIN[_lang][((dow % 7) + 7) % 7];
}

export function monthName(m0, short = false) {
    const n = MONTHS[_lang][m0];
    return short ? n.slice(0, 3) : n;
}

/** First day of the week for the language: tr Monday, en Sunday. */
export function weekStart() {
    return _lang === 'tr' ? 1 : 0;
}

/** Clock header: "Çar 18 Kas" / "Wed 18 Nov". */
export function shortDate(dt) {
    return `${weekdayName(dt.get_day_of_week() % 7, true)} ${dt.get_day_of_month()} ${monthName(dt.get_month() - 1, true)}`;
}

/** Full date for the condensed calendar: "17 Aralık 2026, Perşembe" / "Thursday, 17 December 2026". */
export function longDate(dt) {
    const day = dt.get_day_of_month(), month = monthName(dt.get_month() - 1), year = dt.get_year();
    const wd = weekdayName(dt.get_day_of_week() % 7);
    return _lang === 'tr' ? `${day} ${month} ${year}, ${wd}` : `${wd}, ${day} ${month} ${year}`;
}

export function monthTitle(year, month1) {
    return `${monthName(month1 - 1)} ${year}`;
}
