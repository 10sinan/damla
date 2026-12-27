# Güvenlik politikası

## Desteklenen sürüm

Yalnızca **en son yayımlanan sürüm**, **GNOME Shell 50** üzerinde desteklenir. Düzeltmeler eski sürümlere taşınmaz.

## Güvenlik açığı bildirme

Lütfen **herkese açık bir issue açma.** GitHub'ın özel bildirim özelliğini kullan:
depoda **Security** sekmesi → **Report a vulnerability** (Private vulnerability reporting). Bildirim yalnızca
depo sahibine görünür. Ne olduğunu, nasıl yeniden üretileceğini ve etkilediği sürümü yazman yeterli.

## Hassas alanlar

- **Giriş anahtarını okuyan kod:** `damla@10sinan.github.io/lib/claudeFetch.js`, `damla@10sinan.github.io/lib/claudeRealQuota.js`. İsteğe bağlı gerçek kota açıksa
  `~/.claude/.credentials.json` okunur ve anahtar yalnızca `api.anthropic.com`'a gönderilir (yönlendirme izlenmez).
- **D-Bus köprüsü:** `damla@10sinan.github.io/lib/claudeBridge.js`, oturum veri yolundaki `/org/gnome/Shell/Extensions/Damla`.
  Aynı kullanıcının her süreci çağırabilir. Bildirimler hız sınırlıdır; izin isteklerinde hız sınırı yoktur,
  ekrandakinin arkasında en fazla 8 istek bekler. İzin düğmeleri kendiliğinden onay vermez.
- **Hook'ta sır maskeleme:** `tools/damla-claude-hook`, komut ve mesajlardaki sırları island'a göndermeden önce
  maskeler. Bu **en iyi çabadır, garanti değildir**: kalıplarla eşleşmeyen bir sır maskelenmeyebilir.
- **Müzik kapağı indirme:** `damla@10sinan.github.io/lib/artFetch.js`. Adres oynatıcıdan (tarayıcıda web sayfasından) gelir. Yerel ağa
  çıkan adresler, yönlendirmeler ve 8 MB üstü reddedilir.

Ayrıntılar: [docs/GUIDE.md → Güvenlik ve gizlilik](docs/GUIDE.md#güvenlik-ve-gizlilik).
