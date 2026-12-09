# Müzik kartı: poster + bulanık kapak zemini

Kullanıcı müzik kartının "daha şık" görünmesini istedi. 10 taslak ve 4 karışım arasından **A**'yı seçti: 1'in
bulanık kapak zemini + 2'nin kenara taşan poster kapağı.

## Amaç

- Açık orta island'daki müzik kartı, kapağın kendisiyle boyanmış bir poster gibi görünsün.
- Kartın yüksekliği bugünküyle aynı kalsın (~112 px). Takvim ve bildirimler yerinden oynamasın.

**Kapsam dışı:** kapalı hap (küçük kapak + ekolayzer), "şimdi çalıyor" bildirimi, oynatıcı mantığı, ayarlar.
Yeni ayar eklenmiyor; eski görünüm seçeneği yok (kullanıcı tek karışım istedi).

**Olmaması gerekenler:** island'ın yana genişlemesi; yazının okunmaz olması (açık renkli kapaklarda da);
çalarken ek sürekli CPU yükü; kapak yokken bozuk görünüm.

## Yaklaşımlar

- **Tek kart, karışım** (seçilen): bulanık zemin her zaman, yerleşim A. Tek görünüm, tek test.
- Ayarlardan seçilen üç stil (Poster / Tek satır / Dikey): kullanıcı reddetti; iş ve test üç katı.
- Karışımlar B (dikey), C (tek satır), D (ince poster): A seçildi, çünkü bugünkü düzeni bozmadan en büyük görsel fark.

## Görünüm

```
┌──────────────────────────────────────────────────────────┐
│▓▓▓▓▓▓▓▓▓▒▒░░  Yak                                    ▮▮▯▮ │  ← zemin: kapağın bulanık, koyulaştırılmış hali
│▓▓ KAPAK ▓▒▒░  Aydın Kurtoğlu                              │
│▓▓▓▓▓▓▓▓▓▒▒░░  Heyecan                                     │
│▓▓▓▓▓▓▓▓▓▒▒░░  0:18 ━━━━─────────────────────────── -3:08  │
│▓▓▓▓▓▓▓▓▓▒▒░░            ⏮      ⏸      ⏭                  │
└──────────────────────────────────────────────────────────┘
  kapak kartın sol kenarını üstten alta kaplar, sağa doğru zemine erir
```

- **Zemin:** kapak, kartı tamamen kaplayacak şekilde büyütülür ve bulanıklaştırılır. Üstünde yazının okunması için
  koyulaştıran bir katman var. Şarkı değişince eski zemin yenisine yumuşakça geçer (bugünkü renk geçişi gibi).
- **Kapak:** kartın sol kenarında, kartın tam yüksekliğinde bir kare. Sol köşeleri kartın köşeleriyle aynı yuvarlaklıkta;
  sağ kenarı yaklaşık son %45'inde saydamlaşarak zemine erir. Beyaz çerçeve ve ışık halkası kalkar.
- **Sağ sütun:** başlık, sanatçı, albüm, ekolayzer, ilerleme çubuğu (tıklayınca atlama), süreler, düğmeler bugünkü gibi.
  Değişenler: oynat düğmesi renkli daire değil, sade beyaz ikon (diğer ikisi gibi, biraz daha büyük); ilerleme dolgusu beyaz.
- **Kapak yoksa:** zemin bugünkü düz renk (tema rengi), kapak yerinde koyu bir kare ve müzik simgesi; erime aynı.
- **Hareket:** çalarken kapağın nabız gibi büyüyüp küçülmesi ve ışık halkası kalkar (kapak artık kenarda).
  Akan renk katmanları kalkar; yerini bulanık zemin alır. Kapak değişince bugünkü kayma geçişi kalır.

## Benim kararlarım (değiştirilebilir)

- **Bulanıklık efekt değil, resimden:** kapak çok küçültülüp (≈16 px) tekrar büyütülünce kendiliğinden yumuşak bir
  bulanıklık verir. Şarkı başına bir kez hesaplanır, çalarken ek yük yoktur. `Shell.BlurEffect` her karede çizer ve
  yuvarlak köşeyi bilmez (bkz. `lib/glass.js` notu).
- **Erime de resimden:** kapak resmine sağa doğru azalan saydamlık bir kez yazılır (`roundedPixbuf` gibi). Shader gerekmez.
- Koyulaştırma: zemin üstünde yaklaşık %35 siyah; açık kapaklarda (ör. beyaz) yazı yine okunmalı. Gerekirse kapağın
  parlaklığına göre artırılır.
- Kartın vurgu rengi (ekolayzer, island kenarlığı, island gövde tonu) bugünkü gibi kapaktan gelmeye devam eder.

## Kurucuya kalan

- Katman düzeni ve geçişlerin süresi (`C.COLOUR_MS` kullanılabilir).
- Smoke testine kart düzeni kontrolü: kartın genişliği ve yüksekliği değişmiyor, kapak yokken de kart kuruluyor.
- README görselleri (`tests/docs-shots-body.sh`) yeniden çekilmeli; CHANGELOG "Yayımlanmamış" maddesi.
