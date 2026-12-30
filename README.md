<div align="center">

# Damla

### GNOME'un üst paneli canlansın.

![GNOME Shell 50](https://img.shields.io/badge/GNOME_Shell-50-4a86cf?style=flat-square&logo=gnome&logoColor=white) ![Lisans](https://img.shields.io/badge/lisans-GPL--3.0-5ee6b5?style=flat-square) ![Telemetri yok](https://img.shields.io/badge/telemetri-yok-d97757?style=flat-square)

<img src="docs/img/demo.gif" width="960" alt="Sol, orta ve sağ hap sırayla açılıp kapanıyor">

<br>

## Üç hap: üzerine gel, açılsın

<table>
<tr>
<td width="33%" align="center"><img src="docs/img/stats.png" alt="Sol hap açık: CPU, RAM ve ağ grafikleri, en çok kaynak kullanan programlar"><br><b>Sistem</b><br><sub>CPU, RAM, sıcaklık, disk, canlı grafikler.</sub></td>
<td width="33%" align="center"><img src="docs/img/center.png" alt="Orta hap açık: saat, müzik, takvim, bildirimler ve Claude kartı"><br><b>Saat</b><br><sub>Müzik, takvim, bildirimler, arama.</sub></td>
<td width="33%" align="center"><img src="docs/img/qs.png" alt="Sağ hap açık: ses, Wi-Fi, Bluetooth, simge şeridi ve pil"><br><b>Hızlı ayarlar</b><br><sub>Ses, Wi-Fi, Bluetooth, güç.</sub></td>
</tr>
</table>

## Bir şey olunca haber verir

<table>
<tr>
<td width="50%" align="center"><img src="docs/img/notification.png" alt="Orta hap bir mesaj bildirimini gösteriyor"><br><sub>Bildirim gelir</sub></td>
<td width="50%" align="center"><img src="docs/img/volume.png" alt="Orta hap ses düzeyine kadar yeşil sıvıyla dolu"><br><sub>Sesi değiştirirsin</sub></td>
</tr>
<tr>
<td width="50%" align="center"><img src="docs/img/drops.png" alt="Orta hapın yanında iki damla: biri soluk, biri turuncu"><br><sub>Claude Code çalışır: her oturum bir damla, turuncu olan seni bekliyor</sub></td>
<td width="50%" align="center"><img src="docs/img/claude-done.png" alt="Orta hap dalgalı turuncu çizgiyle Claude is done diyor"><br><sub>Claude işini bitirir</sub></td>
</tr>
</table>

## Kendine göre ayarla

<table>
<tr>
<td width="50%" align="center"><img src="docs/img/theme-ink.png" alt="Siyah Ink teması"><br><sub>Ink (varsayılan)</sub></td>
<td width="50%" align="center"><img src="docs/img/theme-midnight.png" alt="Lacivert Midnight teması"><br><sub>Midnight</sub></td>
</tr>
<tr>
<td width="50%" align="center"><img src="docs/img/theme-sunset.png" alt="Turuncu vurgulu Sunset teması"><br><sub>Sunset</sub></td>
<td width="50%" align="center"><img src="docs/img/glass-frosted.png" alt="Arkasını bulanık gösteren buzlu cam"><br><sub>Buzlu cam (deneysel)</sub></td>
</tr>
</table>

Beş tema, vurgu rengi, cam görünümü, hapların içindeki bölümler ve sıraları, Türkçe ya da İngilizce arayüz.

## Claude Code ne kadar kaldı?

<img src="docs/img/claude.png" width="640" alt="Claude kartı açık: kullanılan token, sıfırlanmaya kadar tahmin, çalışan ve bekleyen oturumlar">

Kullanım, sıfırlanmaya kalan süre, çalışan ve bekleyen oturumlar.

</div>

## Kurulum

```bash
git clone https://github.com/10sinan/damla.git
cd damla
./install.sh
# oturumu kapatıp tekrar aç, sonra:
gnome-extensions enable damla@10sinan.github.io
```

Ayarlar Uzantılar uygulamasında ya da terminalde `damla-config` ile. Her şeyin ayrıntısı [kılavuzda](docs/GUIDE.md).

> **Telemetri yok.** Varsayılan ayarlarla ağa yalnızca çalan şarkının kapağı için çıkılır. Ağ kullanan öbür özellik (Claude'un gerçek kotası) sen açana kadar kapalıdır. Hepsi [kılavuzda](docs/GUIDE.md#güvenlik-ve-gizlilik) listelenir.

<details>
<summary><b>Bilmekte fayda var</b></summary>

- **Bu sayfadaki görseller** varsayılan görünüm değil: Forest teması, yeşil vurgu, cam açık, arayüz İngilizce. Kurunca siyah ve Türkçe gelir.
- **Tam ekranda haplar gizlenir.** Kritik bildirimi GNOME'un kendi balonu gösterir, diğerlerinin sonuncusu tam ekrandan çıkınca orta hapta çıkar.
- **Kilit ekranı** ayrı bir eklenti: [Lokscrn](https://github.com/10sinan/lokscrn). Kilitleyince orta hap kilit ekranına dönüşür.
- **Kısayollar:** <kbd>Super</kbd>+<kbd>R</kbd> arama, <kbd>Super</kbd>+<kbd>S</kbd> hızlı ayarlar.
- **Klasörü silme ya da taşıma:** `install.sh` dosyaları kopyalamaz, bu klasöre bağlantı kurar.
- **Güncellemek için** klasörde `git pull && ./install.sh`, sonra oturumu kapatıp tekrar aç. **Kapatmak için:** `gnome-extensions disable damla@10sinan.github.io`

</details>

<details>
<summary><b>Geliştirme</b></summary>

- `damla@10sinan.github.io/` eklenti, `tools/` terminal araçları, `docs/GUIDE.md` mimari ve modül yazma
- `tests/ci.sh` hızlı testler
- `tests/headless-smoke.sh 3` eklentiyi ayrı, geçici bir GNOME oturumunda dener
- `BODY=tests/docs-shots-body.sh tests/headless-smoke.sh 1 /tmp/shots` bu sayfanın görsellerini yeniden çeker

</details>

Sorun mu var? `journalctl -b -o cat /usr/bin/gnome-shell | grep damla` çıktısıyla [bildir](https://github.com/10sinan/damla/issues). · Güvenlik açığı: [SECURITY.md](SECURITY.md) · [GPL-3.0](LICENSE)
