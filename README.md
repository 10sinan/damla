<div align="center">

# Damla

### GNOME'un üst paneli canlansın.

Üç hap. Üzerine gel, açılsın. Çek, kapansın. Tıklamak yok.<br>
<sub><i>The GNOME top bar, alive: three pills that open on hover.</i></sub>

![GNOME Shell 50](https://img.shields.io/badge/GNOME_Shell-50-4a86cf?style=flat-square&logo=gnome&logoColor=white) ![Wayland](https://img.shields.io/badge/Wayland-ready-ffbc00?style=flat-square) ![Lisans](https://img.shields.io/badge/lisans-GPL--3.0-5ee6b5?style=flat-square) ![Telemetri yok](https://img.shields.io/badge/telemetri-yok-d97757?style=flat-square)

<img src="docs/img/demo.gif" width="840" alt="Sol, orta ve sağ island sırayla açılıyor">

</div>

<br>

<img src="docs/img/islands.png" alt="Üç island aynı anda açık">

<table>
<tr>
<td width="33%" align="center"><b>⚡ Sistem</b><br><sub>CPU, RAM, sıcaklık, ağ, GPU, disk.<br>Canlı grafikler, en çok kaynak yiyenler.</sub></td>
<td width="33%" align="center"><b>🕐 Saat ve takvim</b><br><sub>Takvim, bildirimler, arama (Super+R).<br>Ses ve parlaklık island'da belirir.</sub></td>
<td width="33%" align="center"><b>🎛️ Hızlı ayarlar</b><br><sub>Ses, parlaklık, Wi-Fi, Bluetooth,<br>güç modu, uygulama başına ses.</sub></td>
</tr>
</table>

<br>

<div align="center">

### 🎵 Çalan şarkı, kapağının renklerine bürünür

<img src="docs/img/music-card.png" width="840" alt="Müzik kartı">

### 🤖 Claude Code panelde

<img src="docs/img/claude.png" width="700" alt="Claude Code kullanımı ve açık ajanlar">

<sub>Kullanım, kalan süre, çalışan ajanlar; her oturum hapın yanında bir damla. Bitince ya da onay beklerken bildirim.</sub>

### 🫧 Liquid glass (deneysel) ve temalar

<img src="docs/img/theme-midnight.png" width="840" alt="Midnight teması">

<sub>Arkasını büken cam (deneysel, varsayılan kapalı) ve hazır temalar. Hepsi isteğe bağlı.</sub>

</div>

<br>

## Kurulum

GNOME Shell **50** gerekir.

```bash
git clone https://github.com/10sinan/damla.git
cd damla
./install.sh
# oturumu bir kez kapatıp tekrar aç
gnome-extensions enable damla@10sinan.github.io
```

Ayarlar: Uzantılar uygulaması ya da terminalde `damla-config`. Her şeyin ayrıntısı: **[kılavuz](docs/GUIDE.md)** · Lisans: [GPL-3.0](LICENSE) · Güvenlik: [SECURITY.md](SECURITY.md)

**Gizlilik:** Telemetri yok. Varsayılan olarak ağa yalnızca çalan şarkının kapağı için çıkılır (oynatıcının verdiği `https` adresi). Ağ kullanan diğer özellikler (Claude gerçek kotası) varsayılan kapalıdır. Hepsi [kılavuzda](docs/GUIDE.md#güvenlik-ve-gizlilik) listelenir.
