import type { ControlKey } from "./types";

export const tr: Partial<Record<ControlKey, string>> = {
	title: "Kontrol Paneli",
	description:
		"Bu sitenin önbelleğe alma, önceden yükleme ve görünümünü ayarlayın. Her şey yalnızca tarayıcınızda saklanır.",
	intro:
		"Bu anahtarlar yalnızca kendi tarayıcınızı etkiler. Önbellek seçenekleri Service Worker'a hemen uygulanır.",
	tabCache: "Önbellek ve Gizlilik",
	tabDebug: "Hata ayıklama",
	tabAppearance: "Görünüm",
	tabLanguage: "Dil",
	tabAdvanced: "Gelişmiş",
	cacheTitle: "Önbellek, Çevrimdışı ve Gizlilik",
	cacheDesc:
		"Service Worker'ın kaynakları nasıl önceden yükleyip yenileyeceğini, çevrimdışı yedeği nasıl yöneteceğini ve üçüncü taraf isteklerini nasıl engelleyeceğini kontrol edin.",
	prefetchOnInstall: "Kurulumda tam ön yükleme",
	prefetchOnInstallDesc:
		"Service Worker kurulduğunda tüm bildirimi indir. Bant genişliğinden tasarruf etmek için kapatın.",
	groupPrefetch: "Bağlı resim ön yükleme",
	groupPrefetchDesc:
		"Bir gruptaki resim açıldığında grubun kalanını arka planda getir.",
	backgroundSync: "Arka plan güncellemeleri",
	backgroundSyncDesc:
		"Bildirimi düzenli olarak ve gezinmeden sonra kontrol et, değişen dosyaları sessizce yenile.",
	memoryCache: "Bellek içi önbellek",
	memoryCacheDesc:
		"Sık kullanılan yanıtları bellekte tutarak önbellek isabetlerinde disk okumasını atla. Önerilir.",
	outsideManifest: "Bildirim dışındaki dosyaları önbelleğe al",
	outsideManifestDesc:
		"Bildirimde listelenmeyen aynı kökenli varlıkları istendiğinde sakla.",
	imageTtl: "Uzak resim ömrü",
	imageTtlDesc:
		"Farklı kökenli resimlerin (rastgele arka plan dahil) ne kadar taze kalacağı.",
	imageRefresh: "Resimleri arka planda yenile",
	imageRefreshDesc:
		"Önbellekteki resmi hemen sun ve süresi dolduktan sonra arka planda güncelle.",
	offlineFallback: "Çevrimdışıyken ana sayfaya dön",
	offlineFallbackDesc:
		"Çevrimdışıyken bir sayfaya ulaşılamadığında boş ekran yerine ana sayfayı göster.",
	blockThirdParty: "Üçüncü taraf kaynaklarını engelle",
	blockThirdPartyDesc:
		"Tüm kaynaklar arası istekleri (resimler, betikler, stiller, medya ve daha fazlası) engelleyin ve gizliliğinizi korumak için güvenli yer tutucular sunun.",
	thirdPartyAllowTitle: "Üçüncü taraf izin listesi",
	thirdPartyAllowDesc:
		"Service Worker tarafından engellenen ana makineler burada listelenir ancak siz etkinleştirene kadar devre dışı kalır. Ana makine, joker karakter, köken veya tam URL'yi el ile de ekleyebilirsiniz. Engellenen tüm URL'leri incelemek için kayıtlı bir ana makineye tıklayın.",
	thirdPartyAllowPlaceholder:
		"Ana makine, *.example.com, https://origin veya tam URL",
	thirdPartyAllowAdd: "Ekle",
	thirdPartyAllowInvalid:
		"Geçerli bir ana makine, joker karakter (*.example.com), http(s) kökeni veya tam URL girin.",
	thirdPartyAllowEmpty:
		"Henüz kaydedilmiş engellenen üçüncü taraf ana makinesi yok.",
	thirdPartyAllowLoading: "Engellenen ana makineler yükleniyor…",
	thirdPartyAllowRecorded: "SW tarafından kaydedildi",
	thirdPartyAllowManual: "el ile",
	thirdPartyAllowRemove: "Kaldır",
	thirdPartyAllowRefresh: "Yenile",
	thirdPartyAllowUrls: "URL",
	thirdPartyAllowUrlsLoading: "Engellenen URL'ler yükleniyor…",
	thirdPartyAllowNoUrls:
		"Bu ana makine için kaydedilmiş engellenen URL ayrıntısı yok.",
	thirdPartyAllowLastSeen: "son engelleme",
	thirdPartyAllowRetention: "7 günden eski kayıtlar otomatik olarak silinir.",
	actionsTitle: "Bakım",
	actionCheck: "Güncellemeleri kontrol et",
	actionPrecache: "Her şeyi önceden yükle",
	actionFill: "Eksik dosyaları doldur",
	actionHeaders: "Başlık kurallarını yeniden yükle",
	actionClear: "Önbelleği temizle ve yeniden oluştur",
	actionReregister: "Service Worker'ı yeniden kaydet",
	actionRunning: "Çalışıyor…",
	actionDone: "Tamamlandı",
	actionFailed: "Başarısız",
	clearConfirm:
		"Tüm önbellek dosyaları silinip yeniden indirilsin mi? Ayarlarınız korunur.",
	reregisterConfirm:
		"Service Worker kaydı kaldırılıp yeniden kaydedilsin mi? Sayfa yenilenecek.",
	statusTitle: "Durum",
	statusManifest: "Bildirim girdileri",
	statusCached: "Önbellekteki dosyalar",
	statusHitRate: "Önbellek isabet oranı",
	statusQueue: "Ağ kuyruğu",
	statusOnline: "Çevrimiçi",
	statusOffline: "Çevrimdışı",
	statusNetwork: "Bağlantı",
	statusSw: "Service Worker",
	statusSwActive: "Etkin",
	statusSwNone: "Etkin değil",
	appearanceTitle: "Görünüm",
	appearanceDesc: "Tema rengi, arka plan ve okuma konforu.",
	themeColorLabel: "Tema rengi",
	reset: "Sıfırla",
	themeMode: "Renk modu",
	background: "Rastgele arka plan",
	backgroundDesc: "Rastgele seçilen anime arka plan resmini göster.",
	refreshBackground: "Arka planı şimdi yenile",
	backgroundBlur: "Arka plan bulanıklığı",
	backgroundBlurDesc:
		"Metnin okunabilir kalması için arka planı bulanıklaştır.",
	reduceMotion: "Hareketi azalt",
	reduceMotionDesc: "Sayfa geçişlerini ve animasyonları devre dışı bırak.",
	codeWrap: "Kod bloklarını sar",
	codeWrapDesc:
		"Kod bloklarındaki uzun satırları kaydırmak yerine alt satıra sar.",
	mermaidTransparent: "Yarı saydam Mermaid arka planı",
	mermaidTransparentDesc:
		"Mermaid diyagramının belirlediği renkleri daha düşük opaklıkla kullan. Kapatırsan Mermaid'in özgün renklerini korur.",
	moeTitle: "Ziyaretçi sayacı",
	moeTheme: "Sayaç teması",
	moeThemeDesc:
		"/mct/ altındaki tema klasörü. Kullanılabilir temalar dağıttığınız varlıklara bağlıdır.",
	moeHeight: "Sayaç yüksekliği",
	languageTitle: "Dil",
	languageDesc: "Arayüz dili. Hemen etkili olur.",
	languageHint: "Makale içeriği otomatik olarak çevrilmez.",
	commentLanguageLabel: "Yorum alanı",
	commentLanguageDesc:
		"Yorum bileşeninin kullandığı dil. “Arayüzü takip et” yukarıdaki dille senkronize tutar.",
	commentLanguageAuto: "Arayüzü takip et",
	advancedTitle: "Gelişmiş",
	advancedDesc: "Ayarlarınızı yedekleyin veya baştan başlayın.",
	showExtraPages: "Ek sayfaları göster",
	showExtraPagesDesc:
		"Kenar çubuğunda Önbellek ve Hata ayıklama düğmelerini göster. Gizli sayfalar doğrudan URL karmasıyla açıldığında çalışmaya devam eder.",
	storageNote:
		"Ayarlar yalnızca bu tarayıcıda saklanır. Site verilerini temizlemek bunları sıfırlar.",
	exportPrefs: "Ayarları kopyala",
	importPrefs: "Panodan içe aktar",
	importFailed: "Ayarlar panodan okunamadı.",
	copied: "Panoya kopyalandı",
	copyFailed: "Kopyalanamadı. Metni elle seçin.",
	resetAll: "Tüm ayarları sıfırla",
	resetConfirm:
		"Bu sayfadaki tüm seçenekler varsayılan değerine sıfırlansın mı?",
	debugTitle: "Hata ayıklama",
	debugDesc: "Bu tarayıcı ve Service Worker için seçenekler ve tanılamalar.",
	debugTabOptions: "Seçenekler",
	debugTabDiagnostics: "Tanılamalar",
	debugEnvironment: "Ortam",
	debugServiceWorker: "Service Worker",
	debugUserAgent: "Kullanıcı aracısı",
	debugViewport: "Görüntü alanı",
	debugDpr: "Piksel oranı",
	debugLanguage: "Arayüz dili",
	debugTheme: "Renk modu",
	debugScope: "Kapsam",
	debugController: "Bu sayfayı kontrol ediyor",
	debugRegistration: "Kayıt",
	debugRefresh: "Yenile",
	debugCopy: "Tanılamayı kopyala",
	debugRaw: "Ham veri",
	debugMagicTitle: "SW tanılaması",
	debugMagicDesc:
		"Service Worker'ın kendisi tarafından sunulan salt okunur tanılama. Sayfa yönlendiricisi olmadan açılır.",
	debugMagicStatus: "/_sw/status sayfasını aç",
	debugMagicHelp: "Komut listesini aç",
	debugYes: "Evet",
	debugNo: "Hayır",
	debugNotSupported: "Service Worker desteklenmiyor",
	debugBackendTitle: "Arka uç API adresleri",
	debugBackendDesc:
		"Derleme sırasındaki arka uç adreslerini özel adreslerle geçersiz kılın. Yalnızca bu tarayıcıda saklanır; varsayılanı kullanmak için boş bırakın. Sonraki isteklerde hemen geçerli olur.",
	debugBackendAuth: "Giriş / anahtar arka ucu",
	debugBackendAuthDesc:
		"Giriş, hesap ve makale anahtarı API'lerinin temel adresini geçersiz kılar (arkasına /api/... eklenir).",
	debugBackendTwikoo: "Twikoo yorum arka ucu",
	debugBackendTwikooDesc:
		"Yorum bölümü ve Twikoo yönetiminin kullandığı adresi geçersiz kılar.",
	debugBackendCounter: "MoeCounter sayaç arka ucu",
	debugBackendCounterDesc:
		"Site ziyaret sayacı API adresini geçersiz kılar (sayfa yenilendikten sonra geçerli olur).",
	debugBackendPlaceholder: "Varsayılan adresi kullanmak için boş bırakın",
	debugBackendReset: "Sıfırla",
	debugBackendInvalid:
		"http:// veya https:// ile başlayan bir adres girin; varsayılana dönmek için boş bırakın.",
	unitMinute: "dk",
	unitHour: "sa",
	unitDay: "g",
};
