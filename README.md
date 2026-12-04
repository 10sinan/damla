# Dynamic Island

GNOME Shell 50'nin üst panelini, üzerine gelince açılan üç hapa çeviren bir eklenti. Tıklamak gerekmez.

*A GNOME Shell 50 extension that turns the top bar into three pills that open on hover.*

![Demo: sol, orta ve sağ island üzerine gelince açılıyor (liquid glass, hafif buzlu)](docs/img/demo.gif)

![Orta island: müzik kartı, takvim, bildirimler](docs/img/music-card.png)

| Sol: sistem | Sağ: hızlı ayarlar |
|---|---|
| ![](docs/img/stats-expanded.png) | ![](docs/img/qs-panel.png) |

| Liquid glass ve Claude Code | Kapalı hâlleri |
|---|---|
| ![](docs/img/liquid-glass.png) | ![](docs/img/center-compact.png) ![](docs/img/stats-compact.png) ![](docs/img/qs-compact.png) |

- **Sol:** CPU, RAM, sıcaklık, ağ, pil, GPU, disk; canlı grafikler ve en çok kaynak kullanan uygulamalar.
- **Orta:** saat, müzik kartı, takvim, bildirimler, arama (Super+R). Ses, parlaklık ve bildirimler island'da görünür.
- **Sağ:** ses ve parlaklık, Wi-Fi, Bluetooth, güç modu, uygulama başına ses, pano geçmişi.
- **İsteğe bağlı:** liquid glass görünümü, temalar, Claude Code kullanımı, bildirimleri ve açık ajanları.

Her şey yerelde çalışır. Ayrıntılar, ayarlar ve gizlilik: [kılavuz](docs/GUIDE.md).

## Kurulum

GNOME Shell **50** gerekir.

```bash
git clone https://github.com/10sinan/dynamic-island.git
cd dynamic-island
./install.sh
# oturumu bir kez kapatıp tekrar aç
gnome-extensions enable dynamic-island@10sinan.github.io
```

Ayarlar: Uzantılar uygulaması ya da terminalde `di-config`. Lisans: [GPL-3.0](LICENSE).
