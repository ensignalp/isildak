# Işıldak

Türkçe · **[English](README.en.md)**

GNOME için Spotlight ve Raycast tarzı, klavyeyle çalışan hızlı bir başlatıcı. Tek bir arama kutusundan uygulama açar, hesap yapar, birim ve döviz çevirir, pano geçmişini yönetir, pencereleri yerleştirir, dosyaların içinde arar, snippet yapıştırır, sistemi kontrol eder, projelerini açar, GitHub'a bakar, kabuk komutu çalıştırır ve Claude'a soru sorar.

Işıldak, GNOME Shell'in içinde çalışan bir eklentidir. Global kısayol, odak, yapıştırma ve pencere yerleştirme Wayland'da da X11'de de aynı şekilde çalışır; ayrı bir arka plan süreci ya da `xdotool` gerekmez.

<img src="Screenshot/main-box.png" alt="Açılışta öneriler" width="720">

## Kurulum

GNOME 48–51 gerekir.

```bash
./install.sh
```

Wayland'da oturumu kapatıp açtıktan sonra `./enable.sh` çalıştır ya da Uzantılar uygulamasından **Işıldak**'ı aç.

- Varsayılan kısayol: **Ctrl+Super+Space** · Pano geçmişi: **Ctrl+Super+V**
- Dosya araması için önerilir: `sudo dnf install ripgrep fd-find` (yoksa `grep`/`find` kullanılır).

## Kullanım

Kısayola bas ve yaz.

| Ne | Örnek | Enter | Ctrl+Enter |
|---|---|---|---|
| Uygulamalar (bulanık arama, kullanımdan öğrenir) | `settngs`, `term` | Aç | Yeni pencere |
| Hesap makinesi | `2^10 + sqrt(16)`, `20% of 150`, `5!`, `0xff`, `2pi` | Kopyala | Arama kutusuna yaz |
| Birim çevirme | `10 km to mi`, `72f in c`, `1 GiB to MB`, `2,5 km to m` | Kopyala | Birimiyle kopyala |
| Döviz (ECB günlük kurları) | `100 usd to eur`, `$20 in try`, `250 tl` | Kopyala | Birimiyle kopyala |
| Dosyalar / yollar | `rapor`, `~/İndir`, `/usr/sh` | Aç | Klasörde göster |
| Pencere komutları | `left half`, `maximize`, `next display`, `center` | Uygula | |
| Sistem | `dark mode`, `wifi`, `bluetooth`, `connect buds`, `dnd`, `night light`, `lock`, `restart` | Çalıştır | |
| Snippet (anahtar kelimeyle) | `sig`, `today` | Yapıştır | Kopyala |
| Projeler | proje adı | Editörde aç | Terminalde aç |
| Web / Claude | her şey | Ara / Sor | |

Arama kutusu boşken en çok kullandığın uygulamalar öneri olarak gelir. Sonuçlar Uygulamalar, Komutlar, Dosyalar gibi başlıklar altında gruplanır.

### Klavye

| Tuş | İş |
|---|---|
| ↑ ↓, Tab / Shift+Tab, Ctrl+N / Ctrl+P | Seçimi gezdir |
| Page Up / Page Down, Ctrl+Home / Ctrl+End | Listede atla |
| Enter / Ctrl+Enter (veya Alt+Enter) | Birincil / ikincil eylem |
| Alt+1 … Alt+9 | N'inci sonucu çalıştır |
| Ctrl+Y | Quick Look önizlemesini aç/kapat |
| Esc | Önce yazıyı sil, sonra kapat (moddaysan moddan çık; AI yanıt veriyorsa durdur) |
| Boş kutuda Backspace | Ana aramaya dön |
| Ctrl+Shift+P / Ctrl+Delete | Pano girdisini sabitle / sil |

### Modlar

Bir önek ve boşluk yaz (veya ilgili komutu seç), arama tek bir kaynağa geçsin:

| Önek | Mod | Enter | Ctrl+Enter |
|---|---|---|---|
| `fd ` | **Dosya adları** (fd, yoksa find) | Aç | Klasörde göster |
| `rg ` | **Dosya içeriği** (ripgrep, yoksa grep), eşleşen satır önizlemede vurgulanır | Aç | Klasörde göster |
| `cb ` | **Pano geçmişi** | Yapıştır | Kopyala |
| `sn ` | **Snippet'ler** | Yapıştır | Kopyala |
| `svc ` | **systemd servisleri** (kullanıcı + sistem) | Başlat / Durdur | Yeniden başlat |
| `pkg ` | **Paketler** (PackageKit) | GNOME Software'de aç | Kurulum komutunu kopyala |
| `pj ` | **Projeler**: VS Code (Codium, Cursor, Windsurf, Antigravity dahil), Zed, JetBrains, Android Studio; önizlemede git dalı ve değişiklikler | Son editörde aç | Terminalde aç |
| `gh ` | **GitHub** (`gh` girişinle): boşken PR'ların, inceleme istekleri ve issue'ların; yazınca depo ve issue araması | Tarayıcıda aç | URL'yi kopyala |
| `>` | **Kabuk**: `>du -sh *` ev klasöründe çalışır, çıktı önizlemede (zaman aşımı, geçmiş) | Çalıştır / Durdur | Terminalde çalıştır |
| `ai ` | **AI**: Claude ile sohbet, yanıtlar akarak gelir, takip soruları bağlamı korur | Sor | Panoyu bağlam ekleyerek sor |

Aramalar iptal edilebilir arka plan süreçleriyle çalışır; yazarken hiçbir şey beklemez.

### Pano geçmişi

**Ctrl+Super+V** (veya `cb `) kopyaladıklarını listeler: metin, renk kodu (renk örneğiyle) ve görseller. **Enter, girdiyi kullandığın pencereye doğrudan yapıştırır**; terminallere Ctrl+Shift+V gönderilir. Ctrl+Enter sadece kopyalar, Ctrl+Shift+P sabitler, Ctrl+Delete siler. Geçmiş yalnızca bu bilgisayarda, `~/.local/share/isildak/` içinde tutulur; şifre yöneticilerinin "gizli" diye işaretlediği girdiler hiç kaydedilmez. Ekran kilitliyken kayıt yapılmaz.

### Pencere yönetimi

Başlatıcıya bir pencere komutu yaz ya da *Ayarlar → Windows* sayfasından 23 eylemden her birine ayrı global kısayol ata: yarım ekran, çeyrek, üçte bir, üçte iki, doldur, büyüt, neredeyse büyüt, ortala, eski boyuta dön, sonraki/önceki monitör, küçült, tam ekran, kapat. Pencereler arasında boşluk (gap) bırakılabilir.

### Quick Look

**Ctrl+Y** sonuçların yanında bir önizleme paneli açar: kod ve metin (içerik aramasında eşleşen satır vurgulu), görseller, klasör içeriği, pano girdileri, renkler, uygulamalar, projeler, paketler, servisler, komut çıktıları ve AI sohbeti. Pano, dosya, içerik ve snippet modlarında otomatik açılır.

### Snippet'ler

Ad, isteğe bağlı anahtar kelime ve metinden oluşur; *Ayarlar → Snippets* sayfasından eklenir. Yer tutucular: `{date} {time} {datetime} {weekday} {year} {clipboard} {uuid}`. Anahtar kelimeyi tam yazınca snippet ana aramada en üste çıkar.

### Sistem kontrolleri

Karanlık mod, Rahatsız Etmeyin, gece ışığı, Wi-Fi, Bluetooth ve uçak modu, GNOME'un Hızlı Ayarlar menüsüyle aynı servisler üzerinden değiştirilir; her değişiklik ekranda kısa bir bildirimle onaylanır. Eşleştirilmiş Bluetooth cihazları *Connect / Disconnect <cihaz>* olarak görünür. Yeniden başlat, kapat ve oturumu kapat GNOME'un kendi onay penceresini açar; sistem servisleri polkit üzerinden şifre sorar.

### Script komutları (eklentiler)

`~/.config/isildak/scripts` klasörüne koyduğun çalıştırılabilir dosyalar komut olur (*Ayarlar → Developer → Open Folder* klasörü bir örnekle oluşturur). Bilgiler yorum satırlarında tutulur; `@isildak.` ve `@raycast.` önekleri desteklenir, yani mevcut Raycast script'leri de çalışır:

```bash
#!/usr/bin/env bash
# @isildak.title Selam Ver
# @isildak.mode fullOutput        # silent | compact | fullOutput | inline
# @isildak.icon 👋
# @isildak.packageName Örnekler
# @isildak.argument1 { "type": "text", "placeholder": "isim", "optional": true }
echo "Merhaba, ${1:-dünya}"
```

Argüman alan script'ler argüman ister (birden fazla argümanı ` | ` ile ayır). `fullOutput` çıktıyı önizlemede gösterir, `compact`/`inline` son satırı ekranda bildirim olarak gösterir, `silent` yalnızca hataları bildirir. `needsConfirmation true` çalıştırmak için Ctrl+Enter ister. Klasör izlendiği için değişiklikler anında yansır.

### AI (Claude)

*Ayarlar → AI* sayfasından bir Anthropic API anahtarı ekle; anahtar GNOME keyring'de saklanır (ya da oturumda `ANTHROPIC_API_KEY` tanımla). `ai ` yaz ya da herhangi bir aramanın en altındaki *Ask Claude* satırını seç. Varsayılanlar: `claude-opus-5-5`, efor *medium*, akarak gelen yanıt ve sunucu tarafı yedek model (`fallbacks: "default"`): Claude bir isteği reddederse yanıt uygun başka bir modelde tekrar denenir. Model, efor ve sistem istemi ayarlanabilir. **Uzak MCP sunucuları** (https) eklenebilir; Claude yanıt verirken onların araçlarını Anthropic'in MCP connector'ı üzerinden kullanır, token'lar keyring'de durur. Sen sormadan hiçbir şey gönderilmez; istekler Anthropic hesabına faturalanır. Esc yanıtı durdurur, Ctrl+Delete yeni konuşma başlatır.

## Ayarlar

Uzantılar uygulamasındaki dişli simgesinden açılır (9 sayfa). Kısayol alanları, seçtiğin tuş GNOME'da zaten kullanılıyorsa uyarır ve "Release" ile o tuşu GNOME'dan almayı önerir.

- **General**: ana ve ikinci kısayol, hangi monitörde açılacağı, Esc davranışı, son aramayı hatırlama, üst çubuk simgesi.
- **Appearance**: Sistem / Koyu / Açık tema (Sistem, GNOME'un açık/koyu ayarını izler), seçili satır stili (ince gri, sistem vurgu rengi veya özel renk), arka plan rengi, arkayı karartma, genişlik, konum, köşe yuvarlaklığı, animasyon, yazı ve ikon boyutları, sıkışık satırlar, bölüm başlıkları, tür etiketleri, Alt+N ipuçları, eylem çubuğu, Quick Look ayarları.
- **Search**: en fazla sonuç sayısı, kullanımdan öğrenme ve geçmişi temizleme, açılışta öneriler, her sonuç kaynağını açıp kapatma, varsayılan para birimi, dosya araması klasörleri ve hariç tutulanlar, sistem komutları, arama motoru.
- **Clipboard**: kayıt, görselleri tutma, girdi sayısı, kısayol, Enter'ın yapıştırması veya kopyalaması, temizleme.
- **Snippets**: snippet ekleme, düzenleme, silme.
- **Windows**: arama içinde pencere komutları, boşluk, neredeyse büyüt boyutu, her eylem için kısayol.
- **Developer**: projeler, GitHub, kabuk ve terminal, zaman aşımı, script klasörleri.
- **AI**: API anahtarı, model, efor, sistem istemi, MCP sunucuları.

## Gizlilik

- Kullanım geçmişi, pano geçmişi ve kabuk geçmişi yalnızca bu bilgisayarda (`~/.local/share/isildak/`) tutulur.
- API anahtarı ve MCP token'ları GNOME keyring'de saklanır, ayar dosyalarına yazılmaz.
- Döviz kurları için `api.frankfurter.dev` adresine en fazla günde iki kez yalnızca temel para birimi gönderilir; sorgun gönderilmez.
- Claude'a yalnızca AI modunda sorduğun şey gönderilir. GitHub sorguları senin `gh` girişinle yapılır.

## Geliştirme

```bash
npm run check      # tüm modüllerin söz dizimi + şemanın katı derlemesi
npm test           # birim testleri: hesap makinesi, birimler/döviz, frecency, tuşlar,
                   # pano, pencere geometrisi, arama komutları, snippet'ler,
                   # SSE akışı, markdown, editör kayıtları, script'ler, terminaller
tools/e2e.sh       # eklentiyi izole bir headless GNOME Shell'de (Wayland) çalıştırır:
                   # gerçek kısayola basar, sorgu yazar, test penceresine yapıştırır,
                   # her modu dener ve Claude API'sinin yerel bir taklidiyle konuşur
                   # (tools/mock-claude.py; gerçek API çağrılmaz). Sonuçlar ve ekran
                   # görüntüleri /tmp/isildak-e2e içine yazılır; oturumuna dokunmaz.
```

## Ekran görüntüleri

<img src="Screenshot/app-search.png" alt="Bölüm başlıklarıyla uygulama araması" width="720">
<p><em>Bölüm başlıklarıyla bulanık uygulama araması</em></p>

<img src="Screenshot/calculator.png" alt="Hesap makinesi" width="720">
<p><em>Satır içi hesap makinesi</em></p>

<img src="Screenshot/units.png" alt="Birim çevirme" width="720">
<p><em>Birim çevirme</em></p>

<img src="Screenshot/currency.png" alt="Döviz çevirme" width="720">
<p><em>Döviz çevirme</em></p>

<img src="Screenshot/clipboard.png" alt="Pano geçmişi" width="720">
<p><em>Quick Look ile pano geçmişi</em></p>

<img src="Screenshot/file-search.png" alt="İçerik araması" width="720">
<p><em>Eşleşen satırı vurgulayan içerik araması</em></p>

<img src="Screenshot/ai.png" alt="Claude'a sor" width="720">
<p><em>Claude'a sor: Markdown biçimli, akarak gelen yanıt</em></p>

<img src="Screenshot/shell.png" alt="Kabuk komutu" width="720">
<p><em>Satır içi kabuk komutu ve çıktısı</em></p>

<img src="Screenshot/commands.png" alt="Sistem komutları" width="720">
<p><em>Sistem komutları</em></p>

## Lisans

Copyright (C) 2026 ensignalp

Işıldak özgür bir yazılımdır; GNU Genel Kamu Lisansı'nın 3. sürümü veya (tercihinize göre) daha sonraki
bir sürümü altında yayımlanır. Lisansın tam metni [LICENSE](LICENSE) dosyasındadır.
