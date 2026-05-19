/**
 * Kayıt akışında onaylanan hukuki metinler.
 *
 * TASLAK: Bu metinler bilgilendirme amaçlı taslaklardır ve yürürlüğe girmeden
 * önce bir avukat tarafından gözden geçirilip kuruma özgü bilgilerle
 * ([köşeli parantez] içindeki alanlar) doldurulmalıdır.
 *
 * Sürüm güncellendiğinde LEGAL_DOCUMENT_VERSION ile birlikte backend'deki
 * CONSENT_DOCUMENT_VERSION sabiti de güncellenmelidir.
 */

export const LEGAL_DOCUMENT_VERSION = '2026-05-21';

export type LegalSection = {
  heading: string;
  paragraphs?: string[];
  items?: string[];
};

export type LegalDocument = {
  slug: string;
  title: string;
  intro: string;
  sections: LegalSection[];
};

const UYELIK_SOZLESMESI: LegalDocument = {
  slug: 'uyelik-sozlesmesi',
  title: 'Üyelik Sözleşmesi ve Kullanım Koşulları',
  intro:
    'İşbu Üyelik Sözleşmesi, RUN ERP hizmetine kayıt olan kullanıcı ile hizmet sağlayıcı arasındaki hak ve yükümlülükleri düzenler. Kayıt formundaki onay kutusunu işaretleyerek bu sözleşmeyi okuduğunuzu ve kabul ettiğinizi beyan etmiş olursunuz.',
  sections: [
    {
      heading: '1. Taraflar',
      paragraphs: [
        'İşbu sözleşme; bir tarafta [Şirket Ünvanı] (“Hizmet Sağlayıcı”) ile diğer tarafta hizmete kayıt olan gerçek veya tüzel kişi (“Kullanıcı”) arasında akdedilmiştir.',
        'Hizmet Sağlayıcı bilgileri: [Adres], Mersis No: [Mersis No], E-posta: [E-posta], KEP: [KEP Adresi].',
      ],
    },
    {
      heading: '2. Tanımlar',
      items: [
        'Hizmet: RUN ERP adıyla sunulan, internet üzerinden erişilen kurumsal kaynak planlama yazılımı.',
        'Hesap: Kullanıcının hizmete erişimini sağlayan, e-posta ve şifre ile korunan kullanıcı kaydı.',
        'İçerik: Kullanıcının hizmete girdiği veya hizmet aracılığıyla işlediği her türlü veri.',
      ],
    },
    {
      heading: '3. Sözleşmenin Konusu ve Kapsamı',
      paragraphs: [
        'Sözleşmenin konusu, Hizmet Sağlayıcı tarafından sunulan Hizmet’in Kullanıcı tarafından kullanılmasına ilişkin koşulların belirlenmesidir.',
        'Hizmet Sağlayıcı, Hizmet’in kapsamını, içeriğini ve özelliklerini önceden bildirimde bulunmak kaydıyla değiştirme hakkını saklı tutar.',
      ],
    },
    {
      heading: '4. Üyelik, Hesap Açılışı ve Hesap Güvenliği',
      paragraphs: [
        'Kullanıcı, kayıt sırasında verdiği bilgilerin doğru, güncel ve eksiksiz olduğunu kabul eder.',
        'Hesabın kullanımından doğan tüm işlemlerden Kullanıcı sorumludur. Kullanıcı, şifresini gizli tutmak ve yetkisiz erişim şüphesinde derhal Hizmet Sağlayıcı’yı bilgilendirmekle yükümlüdür.',
      ],
    },
    {
      heading: '5. Kullanıcının Hak ve Yükümlülükleri',
      items: [
        'Kullanıcı, Hizmet’i yürürlükteki mevzuata ve işbu sözleşmeye uygun olarak kullanır.',
        'Kullanıcı, Hizmet’i üçüncü kişilerin haklarını ihlal edecek veya hukuka aykırı amaçlarla kullanamaz.',
        'Kullanıcı, hizmete girdiği içeriklerin hukuka uygunluğundan ve doğruluğundan sorumludur.',
      ],
    },
    {
      heading: '6. Hizmet Sağlayıcının Hak ve Yükümlülükleri',
      paragraphs: [
        'Hizmet Sağlayıcı, Hizmet’i makul özen ve ticari çaba çerçevesinde kesintisiz sunmaya gayret eder; ancak teknik bakım, güncelleme veya mücbir sebeplerden kaynaklanan kesintilerden sorumlu tutulamaz.',
        'Hizmet Sağlayıcı, sözleşmeye aykırı kullanım tespit etmesi hâlinde hesabı askıya alabilir veya sonlandırabilir.',
      ],
    },
    {
      heading: '7. Ücretlendirme ve Ödeme',
      paragraphs: [
        'Hizmet’in ücretlendirme koşulları, seçilen paket ve Hizmet Sağlayıcı tarafından ayrıca bildirilen fiyat listesi kapsamında belirlenir.',
        'Ücretlere ilişkin vergiler ve yasal kesintiler Kullanıcı’ya aittir. [Ödeme ve faturalandırma koşulları buraya eklenecektir.]',
      ],
    },
    {
      heading: '8. Fikri Mülkiyet Hakları',
      paragraphs: [
        'Hizmet’e ilişkin tüm yazılım, tasarım, marka ve içerikler Hizmet Sağlayıcı’ya veya lisans verenlerine aittir.',
        'Kullanıcının hizmete girdiği veriler üzerindeki haklar Kullanıcı’da kalır; Hizmet Sağlayıcı bu verileri yalnızca Hizmet’in sunulması amacıyla işler.',
      ],
    },
    {
      heading: '9. Sözleşmenin Süresi ve Feshi',
      paragraphs: [
        'Sözleşme, kayıt tarihinde yürürlüğe girer ve taraflardan biri feshetmedikçe yürürlükte kalır.',
        'Taraflar sözleşmeyi [bildirim süresi] önceden yazılı bildirimle feshedebilir. Fesih hâlinde Kullanıcı verilerinin tasfiyesi Gizlilik Politikası’nda belirtilen sürelere tabidir.',
      ],
    },
    {
      heading: '10. Mücbir Sebep',
      paragraphs: [
        'Doğal afet, salgın, savaş, siber saldırı, altyapı arızası gibi tarafların kontrolü dışındaki olaylar mücbir sebep sayılır ve bu hâllerde ifa edilemeyen yükümlülükler için taraflar sorumlu tutulamaz.',
      ],
    },
    {
      heading: '11. Uyuşmazlıkların Çözümü ve Yürürlük',
      paragraphs: [
        'İşbu sözleşmeden doğan uyuşmazlıklarda [yetkili mahkeme ve icra daireleri] yetkilidir ve Türkiye Cumhuriyeti hukuku uygulanır.',
        'Sözleşme, Kullanıcı tarafından elektronik ortamda onaylandığı tarihte yürürlüğe girer.',
      ],
    },
  ],
};

const GIZLILIK_POLITIKASI: LegalDocument = {
  slug: 'gizlilik-politikasi',
  title: 'Gizlilik Politikası',
  intro:
    'Bu Gizlilik Politikası, RUN ERP hizmeti kapsamında kişisel verilerinizin ve diğer bilgilerinizin nasıl toplandığını, kullanıldığını ve korunduğunu açıklar. Kişisel verilerin işlenmesine ilişkin ayrıntılı bilgilendirme için KVKK Aydınlatma Metni’ni de inceleyiniz.',
  sections: [
    {
      heading: '1. Kapsam ve Amaç',
      paragraphs: [
        'Bu politika, hizmete kayıt olan ve hizmeti kullanan kişilere ait bilgilerin işlenmesine uygulanır.',
        'Amacı, hangi bilgilerin hangi gerekçeyle toplandığı konusunda şeffaf bilgi sunmaktır.',
      ],
    },
    {
      heading: '2. Toplanan Bilgiler',
      items: [
        'Kimlik ve iletişim bilgileri: ad soyad, şirket adı, e-posta, telefon.',
        'Hesap bilgileri: şifre (geri döndürülemez biçimde şifrelenmiş olarak saklanır).',
        'Kullanım ve teknik veriler: IP adresi, tarayıcı bilgisi, oturum kayıtları, işlem günlükleri.',
        'Hizmet kapsamında girdiğiniz operasyonel veriler.',
      ],
    },
    {
      heading: '3. Bilgilerin Kullanımı',
      items: [
        'Hizmet’in sunulması, hesabınızın oluşturulması ve yönetilmesi.',
        'Güvenliğin sağlanması, kötüye kullanımın önlenmesi ve denetim.',
        'Yasal yükümlülüklerin yerine getirilmesi.',
        'İzin vermeniz hâlinde ürün duyuruları ve bilgilendirmelerin iletilmesi.',
      ],
    },
    {
      heading: '4. Çerezler (Cookie) ve Benzer Teknolojiler',
      paragraphs: [
        'Hizmet, oturum yönetimi ve temel işlevsellik için zorunlu çerezler kullanır.',
        'Tercihe bağlı analitik veya pazarlama çerezleri kullanılması hâlinde, bu çerezler yalnızca açık onayınızla etkinleştirilir. [Çerez listesi ve süreleri buraya eklenecektir.]',
      ],
    },
    {
      heading: '5. Bilgilerin Paylaşımı ve Aktarımı',
      paragraphs: [
        'Bilgileriniz, hizmetin sunulması için gerekli olduğu ölçüde ve gizlilik yükümlülüğü altındaki tedarikçilerle (örneğin barındırma/altyapı sağlayıcısı) paylaşılabilir.',
        'Yasal bir zorunluluk bulunması hâlinde yetkili kamu kurumlarıyla paylaşım yapılabilir. Bilgileriniz pazarlama amacıyla üçüncü kişilere satılmaz.',
      ],
    },
    {
      heading: '6. Veri Güvenliği',
      items: [
        'Aktarımda ve dinlenme hâlinde verilerin korunması için şifreleme ve erişim denetimleri uygulanır.',
        'Şifreler geri döndürülemez algoritmalarla saklanır; yetkisiz erişime karşı oturum ve token süreleri sınırlandırılır.',
        'Erişim, görev tanımı gereği yetkili personelle sınırlıdır ve kayıt altına alınır.',
      ],
    },
    {
      heading: '7. Saklama Süreleri',
      paragraphs: [
        'Bilgiler, işlenme amacının gerektirdiği ve ilgili mevzuatın öngördüğü süre boyunca saklanır.',
        'Sürenin sonunda veriler silinir, yok edilir veya anonim hâle getirilir. [Saklama süresi tablosu buraya eklenecektir.]',
      ],
    },
    {
      heading: '8. Haklarınız ve İletişim',
      paragraphs: [
        'Kişisel verilerinize ilişkin haklarınız KVKK Aydınlatma Metni’nde ayrıntılı olarak açıklanmıştır.',
        'Talep ve sorularınız için: [E-posta] / [KEP Adresi].',
      ],
    },
    {
      heading: '9. Politika Güncellemeleri',
      paragraphs: [
        'Bu politika zaman zaman güncellenebilir. Güncel sürüm, sürüm bilgisiyle birlikte bu sayfada yayımlanır.',
      ],
    },
  ],
};

const KVKK_AYDINLATMA: LegalDocument = {
  slug: 'kvkk-aydinlatma-metni',
  title: 'KVKK Aydınlatma Metni',
  intro:
    '6698 sayılı Kişisel Verilerin Korunması Kanunu (“KVKK”) md. 10 kapsamında, kişisel verilerinizin işlenmesine ilişkin olarak veri sorumlusu sıfatıyla sizi bilgilendirmek amacıyla hazırlanmıştır. Kayıt formundaki onay kutusunu işaretleyerek bu metni okuduğunuzu ve bilgilendirildiğinizi beyan etmiş olursunuz.',
  sections: [
    {
      heading: '1. Veri Sorumlusu',
      paragraphs: [
        'Kişisel verileriniz, veri sorumlusu sıfatıyla [Şirket Ünvanı] tarafından işlenmektedir.',
        'İletişim: [Adres], E-posta: [E-posta], KEP: [KEP Adresi].',
      ],
    },
    {
      heading: '2. İşlenen Kişisel Veriler',
      items: [
        'Kimlik ve iletişim verileri: ad soyad, şirket adı, e-posta, telefon.',
        'İşlem güvenliği verileri: IP adresi, tarayıcı/cihaz bilgisi, oturum ve onay kayıtları.',
        'Hizmetin kullanımı sırasında oluşan kullanım ve log verileri.',
      ],
    },
    {
      heading: '3. Kişisel Verilerin İşlenme Amaçları',
      items: [
        'Üyelik kaydının oluşturulması ve hizmetin sunulması.',
        'Bilgi güvenliği süreçlerinin yürütülmesi ve kötüye kullanımın önlenmesi.',
        'Hukuki yükümlülüklerin yerine getirilmesi ve yetkili kurumlara bilgi verilmesi.',
        'Açık rıza vermeniz hâlinde ticari elektronik ileti gönderilmesi.',
      ],
    },
    {
      heading: '4. Kişisel Verilerin İşlenmesinin Hukuki Sebepleri',
      paragraphs: [
        'Kişisel verileriniz KVKK md. 5 uyarınca; bir sözleşmenin kurulması veya ifasıyla doğrudan ilgili olması, veri sorumlusunun hukuki yükümlülüğünü yerine getirmesi ve ilgili kişinin temel hak ve özgürlüklerine zarar vermemek kaydıyla veri sorumlusunun meşru menfaati hukuki sebeplerine dayanılarak işlenir.',
        'Ticari elektronik ileti gönderimi gibi rıza gerektiren işlemler yalnızca açık rızanıza dayanılarak yapılır ve rızanızı dilediğiniz zaman geri alabilirsiniz.',
      ],
    },
    {
      heading: '5. Kişisel Verilerin Aktarılması',
      paragraphs: [
        'Kişisel verileriniz; hizmetin sunulması için gerekli olduğu ölçüde, gizlilik yükümlülüğü altındaki tedarikçilere (barındırma/altyapı sağlayıcısı vb.) ve yasal zorunluluk hâlinde yetkili kamu kurum ve kuruluşlarına KVKK md. 8 ve md. 9’a uygun olarak aktarılabilir.',
        'Yurt dışına aktarım söz konusu olduğunda KVKK md. 9’daki koşullara uyulur. [Yurt dışı aktarım yapılıp yapılmadığı buraya netleştirilecektir.]',
      ],
    },
    {
      heading: '6. Kişisel Veri Toplamanın Yöntemi',
      paragraphs: [
        'Kişisel verileriniz; kayıt formu, hizmetin kullanımı ve elektronik sistemler aracılığıyla otomatik ve kısmen otomatik yollarla toplanır.',
      ],
    },
    {
      heading: '7. Kişisel Verilerin Saklanma Süresi',
      paragraphs: [
        'Kişisel verileriniz, işlenme amacının gerektirdiği ve ilgili mevzuatın öngördüğü süre boyunca saklanır; sürenin sonunda silinir, yok edilir veya anonim hâle getirilir.',
      ],
    },
    {
      heading: '8. İlgili Kişinin Hakları (KVKK md. 11)',
      paragraphs: ['KVKK md. 11 uyarınca veri sorumlusuna başvurarak aşağıdaki haklara sahipsiniz:'],
      items: [
        'Kişisel verinizin işlenip işlenmediğini öğrenme ve işlenmişse buna ilişkin bilgi talep etme.',
        'İşlenme amacını ve amaca uygun kullanılıp kullanılmadığını öğrenme.',
        'Yurt içinde veya yurt dışında verilerin aktarıldığı üçüncü kişileri bilme.',
        'Eksik veya yanlış işlenmiş verilerin düzeltilmesini isteme.',
        'Kanundaki şartlar çerçevesinde verilerin silinmesini veya yok edilmesini isteme.',
        'Düzeltme, silme ve yok etme işlemlerinin aktarıldığı üçüncü kişilere bildirilmesini isteme.',
        'Münhasıran otomatik sistemlerle analiz sonucu aleyhinize bir sonucun ortaya çıkmasına itiraz etme.',
        'Kanuna aykırı işleme nedeniyle zarara uğramanız hâlinde zararın giderilmesini talep etme.',
      ],
    },
    {
      heading: '9. Başvuru ve İletişim',
      paragraphs: [
        'Haklarınıza ilişkin taleplerinizi, Veri Sorumlusuna Başvuru Usul ve Esasları Hakkında Tebliğ’e uygun olarak [E-posta] veya [KEP Adresi] üzerinden ya da yazılı olarak [Adres] adresine iletebilirsiniz.',
        'Talebiniz, niteliğine göre en kısa sürede ve en geç otuz gün içinde sonuçlandırılır.',
      ],
    },
  ],
};

export const LEGAL_DOCUMENTS: Record<string, LegalDocument> = {
  [UYELIK_SOZLESMESI.slug]: UYELIK_SOZLESMESI,
  [GIZLILIK_POLITIKASI.slug]: GIZLILIK_POLITIKASI,
  [KVKK_AYDINLATMA.slug]: KVKK_AYDINLATMA,
};
