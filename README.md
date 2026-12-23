# PixelForge Studio

PixelForge Studio, görselleri herhangi bir sunucuya yüklemeden doğrudan tarayıcı içerisinde dönüştürmek, düzenlemek ve dışa aktarmak için geliştirilmiş bağımlılıksız bir web uygulamasıdır.

Uygulama statik HTML, CSS ve JavaScript dosyalarından oluşur. Temel kullanım için backend, veritabanı, üyelik sistemi veya API anahtarı gerekmez.

<p align="center">
  <a href="https://gorkemhc.github.io/PixelForge/">
    <img src="https://img.shields.io/badge/Canlı%20Demo-PixelForge-111827?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Canlı Demo">
  </a>
  <a href="https://github.com/gorkemhc/PixelForge">
    <img src="https://img.shields.io/badge/GitHub-Repository-181717?style=for-the-badge&logo=github" alt="GitHub Repository">
  </a>
</p>

---

## Canlı Demo

PixelForge Studio’yu kurulum yapmadan tarayıcı üzerinden deneyebilirsiniz:

**[PixelForge Studio’yu Aç](https://gorkemhc.github.io/PixelForge/)**

> Pano erişimi, dosya işlemleri ve bazı tarayıcı API’lerinin doğru çalışması için uygulamanın HTTPS veya yerel sunucu üzerinden açılması önerilir.

---

## Proje Hakkında

PixelForge Studio; görsel dönüştürme, kırpma, yeniden boyutlandırma, efekt uygulama, filigran ekleme ve toplu çıktı alma işlemlerini tek bir arayüzde birleştirir.

Kullanıcı tarafından eklenen dosyalar varsayılan kullanımda cihazdan dışarı gönderilmez. Görsel işleme ve dışa aktarma işlemleri tarayıcı içerisinde gerçekleştirilir.

Projenin temel hedefleri:

- Hızlı ve erişilebilir görsel düzenleme deneyimi sunmak
- Sunucuya dosya yükleme zorunluluğunu ortadan kaldırmak
- Harici çalışma zamanı bağımlılıklarını en aza indirmek
- Masaüstü ve mobil cihazlarda kullanılabilir bir arayüz oluşturmak
- Kullanılmayan veya desteklenmeyen özellikleri çalışıyormuş gibi göstermemek

---

## Öne Çıkan Özellikler

### Dosya Yönetimi

- Çoklu dosya seçme
- Sürükle ve bırak desteği
- Panodan görsel yapıştırma
- Dosya sıralama ve kaldırma
- Sıralı işlem durumu
- Dosya boyutu ve biçim doğrulama
- En fazla 20 dosyayla toplu işlem

### Görsel Dönüştürme

- PNG
- JPG ve JPEG
- WebP
- Tarayıcı destekliyorsa AVIF
- Gerçek tek kare GIF
- ICO
- PDF
- ZIP arşivi

### Kırpma ve Boyutlandırma

- Fare ve dokunmatik ekran desteği
- Tutamaçlarla serbest kırpma
- Oran kilidi
- Özel genişlik ve yükseklik
- Piksel, santimetre ve inç ölçüleri
- DPI seçimi
- Sosyal medya ölçüleri
- Döndürme ve çevirme işlemleri

Hazır kırpma oranları:

- 1:1
- 4:3
- 3:4
- 16:9
- 9:16
- 3:2
- 2:3

### Efekt ve Düzenleme Araçları

- Canlı temel efektler
- Gelişmiş görsel ayarları
- Parlaklık ve kontrast kontrolleri
- Renk ve ton düzenlemeleri
- Orijinal ve sonuç karşılaştırması
- Geri alma ve yineleme
- Ayarları sıfırlama

### Bölgesel Maske Sistemi

- Fırça
- Silgi
- Dikdörtgen
- Daire
- Bölgesel efekt uygulama
- Son 10 maske durumunu saklayan maske geçmişi

### Filigran

- Metin filigranı
- Logo ve görsel filigranı
- Sürüklenebilir konumlandırma
- Saydamlık ayarı
- Boyutlandırma
- Tekrarlanan filigran modu

### Renk Araçları

- HEX renk değerleri
- RGB renk değerleri
- HSL renk değerleri
- Dinamik renk paleti örneği
- Anlık renk önizlemesi

### Kullanıcı Deneyimi

- Karanlık ve açık tema
- Mobil uyumlu arayüz
- Dokunmatik ekran desteği
- Klavye ve fare etkileşimleri
- `prefers-reduced-motion` desteği
- Erişilebilir form alanları ve kontroller

---

## Ekran Görüntüleri

### Ana Sayfa

![PixelForge Ana Sayfa](docs/screenshots/ana-sayfa.png)

### Araçlar

![PixelForge Araçlar](docs/screenshots/araclar.png)

### Studio Filigran Aracı

![PixelForge Filigran](docs/screenshots/studio-filigran.png)

> Görseller görüntülenmiyorsa dosya adlarının `docs/screenshots/` klasöründeki gerçek dosya adlarıyla eşleştiğini kontrol edin.

---

## Kullanılan Teknolojiler

- HTML5
- Modern CSS
- Vanilla JavaScript
- Canvas 2D API
- Blob API
- Object URL API
- File API
- Clipboard API
- Pointer Events
- Node.js tabanlı yerel geliştirme sunucusu

PixelForge Studio’nun çalışma zamanı için npm paketi veya frontend framework bağımlılığı bulunmaz.

---

## Özel Kodlayıcılar

Projede bazı çıktı biçimleri için bağımlılıksız kodlayıcılar kullanılır:

- GIF89a tek kare GIF kodlayıcısı
- PNG verisi gömülü ICO kapsayıcısı
- JPEG görüntü akışlı PDF 1.4 üreticisi
- CRC32 doğrulamalı ZIP arşiv üreticisi
- Tarayıcı tabanlı Canvas çıktı sistemi

---

---

iletişim >> [GitHub](https://github.com/gorkemhc) · [LinkedIn](https://www.linkedin.com/in/gorkemhicyilmaz/) · [E-posta](mailto:gorkemhcylmz0@gmail.com)

