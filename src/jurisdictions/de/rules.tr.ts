import type { DeRuleId } from './rules.js';

/**
 * Turkish titles and summaries of the German rule catalog (UI). Typed against
 * `DeRuleId`, so every rule must be translated. Legal references are shared
 * with rules.ts and stay German. Terms: docs/TURKISH.md.
 */
export const DE_RULE_TEXTS_TR: Record<DeRuleId, { title: string; summary: string }> = {
  'DE.23.DISPOSAL': {
    title: 'Özel satış işlemi (§ 23 EStG)',
    summary:
      'Kriptoyu euro veya başka bir para birimi karşılığında satmak, başka bir kripto varlıkla takas etmek veya onunla ödeme yapmak “privates Veräußerungsgeschäft” sayılır. Kazanç veya zarar, yalnızca birimler bir yıl veya daha kısa süre elde tutulduysa doğar.',
  },
  'DE.23.SWAP': {
    title: 'Kriptodan kriptoya takas',
    summary:
      'Takas, verdiğiniz coinin satışı ve aldığınız coinin alımıdır. Satış bedeli, alınan coinin piyasa değeridir; yeni coinin alış fiyatı, verilen coinin piyasa değeridir. Yeni coinin elde tutma süresi takas günü başlar. Bir coinin aynı coinle değiştirilmesi takas değildir: hiçbir şey satılmaz, aradaki fark ücret sayılır.',
  },
  'DE.23.FIFO_PER_WALLET': {
    title: 'İlk giren ilk çıkar (FIFO), cüzdan başına',
    summary:
      'Birimler tek tek ayırt edilemiyorsa, elde tutma süresi için ilk alınan birimler ilk satılmış sayılır (FIFO). Maliyet için BMF, eldeki coinlerin ortalama maliyetini esas alır ve kolaylık olarak FIFO yöntemine izin verir; bu hesaplama ikisi için de FIFO kullanır. Yöntem her cüzdan / borsa hesabı ve her varlık için ayrı uygulanır; bir cüzdandaki bir coin için seçilen yöntem, oradaki o adlı coinlerin tümü satılana kadar korunur. Cüzdan başına hesaplama BMF görüşüdür. Aşağı Saksonya Finanzgericht’i, bir alım satım platformunda satılan bitcoinler için bunu onayladı (25.09.2026): sahibinin donanım cüzdanındaki daha eski bitcoinler satışı vergisiz yapmadı. Davacı temyize gitti; Bundesfinanzhof, tüm cüzdanların birlikte sayılıp sayılmayacağına IX R 17/26 numarasıyla karar verecek. Tüm cüzdanlar birlikte sayıldığında daha az vergi ödeyecek olanlar, o zamana kadar bir vergi tahakkukunu bu davayı anan bir itirazla (Einspruch) açık tutabilir; işlem o zaman karara kadar yasa gereği durur.',
  },
  'DE.23.HOLDING_PERIOD': {
    title: 'Bir yıllık elde tutma süresi (Haltefrist)',
    summary:
      'Bir satış, yalnızca alış ile satış arasında en fazla bir yıl varsa vergiye tabidir. Alış günü sayılmaz: 15.03.2024 tarihinde alındı → 15.03.2025 tarihine kadar (o gün dahil) vergiye tabi, 16.03.2025 tarihinden itibaren vergisiz. Staking veya borç verme (lending) süreyi on yıla uzatmaz: BMF yazısı bunu para birimi ve ödeme tokenları için söyler (Rz. 63). Utility tokenlar için soruyu açık bırakır; bu hesaplama onlar için de bir yıl sayar.',
  },
  'DE.23.GAIN': {
    title: 'Kazanç = satış bedeli − alış maliyeti − satış giderleri',
    summary:
      'Kazanç, satış bedelinden satılan birimlerin alış maliyeti ve satışla doğrudan ilgili giderler (Werbungskosten, örneğin işlem ücretleri) düşülerek bulunur.',
  },
  'DE.23.YEAR': {
    title: 'Bir satış hangi yılda sayılır',
    summary:
      'Bir satış, bedelinin alındığı yılda sayılır; alış maliyeti ve ücretler de aynı yılda düşülür. Çoğu zaman bedel satış günü gelir. Bir platform coini alıp karşılığını ancak ertesi yıl öderse kazanç veya zarar ertesi yıla aittir ve o yılın muafiyet sınırı (Freigrenze) geçerlidir. Alınmış olması, üzerinde tasarruf edebilmeniz demektir: hesabınıza geçmiş veya cüzdanınıza gelmiş olması. Coinlerin bir yıldan uzun süre elde tutulup tutulmadığını yine satış günü belirler. Bundesfinanzhof bunu arsa ve şirket payı satışları için kararlaştırdı; BMF yazısı bu durumdan söz etmez. Ödeme, coinler çıkmadan önce geldiyse satış, coinlerin çıktığı yılda sayılır.',
  },
  'DE.23.FEES': {
    title: 'İşlem ücretleri',
    summary:
      'Alırken ödenen ücretler alış maliyetini artırır (Anschaffungsnebenkosten); bir ödülü veya airdropu talep etmek için ödenen ağ ücreti de öyle. Satarken ödenen ücretler kazancı azaltır (Werbungskosten). Satış ücretleri, satışın vergiye tabi ve vergisiz kısımları arasında bölünür.',
  },
  'DE.23.SWAP_FEES': {
    title: 'Takasın ücreti',
    summary:
      'İki coinin takası hem satış hem alımdır, bu yüzden ücreti ikisine de ait olabilir. BMF yazısı, satışla ilgili işlem ücretlerini verilen coinin satış gideri sayar; ücret hangi coinle ödenirse ödensin, varsayılan budur. Yazı, alımın ek maliyetlerine de yer verir: başka programlar ücreti alınan coinin maliyetine ekler; bu, ayarlarda seçilebilir.',
  },
  'DE.NETWORK_FEE': {
    title: 'Kriptoyla ödenen ücretler',
    summary:
      'Bir ücreti coinlerle ödemek (örneğin coinleri kendi cüzdanlarınız arasında taşırken ağ ücreti), bu coinlerin piyasa değerinden elden çıkarılması sayılır. BMF yazısı bunu açıkça ele almaz; diğer görüş (elden çıkarma yok) ayarlarda seçilebilir.',
  },
  'DE.23.FREIGRENZE': {
    title: 'Özel satışların muafiyet sınırı (Freigrenze)',
    summary:
      'Yılın tüm özel satışlarından elde edilen toplam net kazanç 1.000 € altındaysa (2023 yılına kadar 600 €) tamamen vergisizdir. Bu bir sınırdır, istisna tutarı değildir: 1.000 € veya üzerinde tutarın tamamı vergiye tabidir. Kişi başına geçerlidir ve kripto dışındaki özel satışları da (altın, döviz, …) kapsar.',
  },
  'DE.23.LOSSES': {
    title: 'Özel satış zararları',
    summary:
      'Özel satış zararları yalnızca özel satış kazançlarından mahsup edilebilir; önce aynı yıl içinde (kripto, altın, gayrimenkul ve diğer özel satışlar birlikte). Kazancınız olmasa bile zararları beyan edin ki Finanzamt kayda geçirsin.',
  },
  'DE.23.LOSS_CARRYOVER': {
    title: 'Zararın önceki yıla taşınması ve sonraki yıllara devri',
    summary:
      'Kendi yılında kullanılmayan özel satış zararı önce bir önceki yıla (yalnızca bir yıl) taşınır ve o yılın vergiye tabi özel satış kazancından mahsup edilir; kalanı süre sınırı olmadan sonraki yıllara devredilir. Muafiyet sınırı, zararlar mahsup edilmeden önce denetlenir: sınırın altındaki kazanç vergisizdir ve zarar tüketmez; sınırda veya üzerindeki kazanç ise mahsuptan sonra kalan tutar sınırın altında olsa bile vergiye tabi kalır (BFH IX R 27/04). Önceki yıla taşımadan vazgeçebilirsiniz: 2022 ve sonrasının zararlarında yalnızca tamamen, daha öncekilerde başvuruda tutarı belirterek kısmen de. Kalan zararı Finanzamt her yıl için ayrı bir bildirimle tespit eder: zarardan geri taşınan kısım çıkarılır, önceki yıllardan kalan eklenir. Bu yüzden bildirimde hâlâ görünen bir zarar geri taşınmamıştır.',
  },
  'DE.23.LOSS_REALISATION': {
    title: 'Zararı gerçekleştirmek (satış ve geri alım)',
    summary:
      'Bir yıl veya daha kısa süre elde tutulan coinleri zararına satmak, aynı yılın özel satış kazançlarından mahsup edilen bir zararı gerçekleştirir; bu, yılı muafiyet sınırının altına indirebilir ve kazancın tamamı vergisiz olur. Alman hukukunda “wash sale” kuralı yoktur: aynı coinleri hemen geri almak zararı ortadan kaldırmaz. BFH, hisseleri zararına satıp aynılarını aynı gün başka bir fiyattan geri almayı kötüye kullanma (§ 42 AO) saymadı; kripto için henüz bir karar yok. Geri alınan coinler yeni bir alış tarihi ve yeni bir elde tutma süresi alır.',
  },
  'DE.22.3.INCOME': {
    title: 'Staking, lending ve benzeri gelirler (§ 22 Nr. 3 EStG)',
    summary:
      'Staking, borç verme (lending), (ticari olmayan) madencilik, masternode ve bounty ödülleri, coin olarak da para olarak da ödense “sonstige Einkünfte” (diğer gelirler) sayılır. Aldığınız andaki piyasa fiyatıyla değerlenirler. Platformun ödülden kestiği komisyon hesaba katılmaz: gelir, ödülden geriye kalandır.',
  },
  'DE.MINING': {
    title: 'Madencilik ve kendi düğümleriniz: özel mi, işletme mi',
    summary:
      'Blok oluşturmak (madencilik, kendi doğrulayıcınız) ve masternode işletmek ağa verilen bir hizmettir, özel mal varlığının yönetimi değildir. Tekrarlanarak yapılıyor ve uzun vadede kâr getirmeye elverişliyse tutarı ne olursa olsun bir işletmedir (Gewerbebetrieb, § 15 EStG): ödüller işletme geliridir, coinler işletmeye aittir ve satışları orada elde tutma süresi ve muafiyet sınırı olmadan vergiye tabidir. Yalnızca bu yoksa, örneğin bir kez veya ara sıra yapıldıysa, ödüller diğer gelirdir (§ 22 Nr. 3) ve coinler özel mal varlığıdır. Veriler hangisi olduğunu göstermez: hesaplama ikincisini varsayar, bunu her ödülde ve bu coinlerin her satışında belirtir ve yılda bir kez sorar. Başkasının doğrulayıcısına, bir havuza veya bir platformun staking hizmetine verilen coinler kastedilmez; bu özel kalır. Dosya kendi doğrulayıcınızın ödüllerini staking olarak adlandırıyorsa türünü “Masternode veya kendi doğrulayıcı ödülü” yapın.',
  },
  'DE.22.3.ACCRUAL': {
    title: 'Staking ödülü ne zaman alınmış sayılır',
    summary:
      'Bir ödül, üzerinde tasarruf edebildiğinizde alınmış olur. BMF kolaylık olarak, yıl içinde ödülün talep edildiği (cüzdana geçtiği) anı kabul eder; yıl sonuna kadar talep edilmeyen ödül en geç 31 Aralık’ta alınmış sayılır. Bir şey yapmadan hesaba geçen ödüller (çoğu platform) hesaba geçtikleri anda alınmıştır. Bir cüzdan ödülü ancak çekildiğinde veya talep edildiğinde gösteriyorsa (Sui, NEAR, Tron), her 31 Aralık’a kadar kazanılan kısım o gün, o günkü değeriyle kaydedilir; bu kısım, geçen sürenin ve cüzdan gösteriyorsa her an stake edilen miktarın payıdır (varsayım: ödül bu oranda birikti). Kalanı talep anında kaydedilir.',
  },
  'DE.22.3.LENDING': {
    title: 'Coin borç vermenin geliri (§ 22 Nr. 3 EStG, tartışmalı)',
    summary:
      'Coin borç vermenin faizi, staking ödülleri gibi sayılır: alındığı andaki piyasa değeriyle diğer gelir, kişisel oranla vergilenir (BMF görüşü, burada bu izlenir). Finanzgericht Köln, bir platform üzerinden ödünç verilen bitcoin için aynı yönde karar verdi (10.09.2025): bitcoin yasal ödeme aracı değildir, bu yüzden onu ödünç vermek bir para alacağı ve 25 % sabit oranlı sermaye geliri doğurmaz. Davacı temyize gitti; Bundesfinanzhof VIII R 22/25 numarasıyla karar verecek. O zamana kadar bir vergi tahakkuku, bu davayı anan bir itirazla (Einspruch) açık tutulabilir; işlem o zaman karara kadar yasa gereği durur.',
  },
  'DE.AWV': {
    title: 'Bundesbank’a bildirim (§ 67 AWV): vergi değildir',
    summary:
      'Almanya’da mukim olanlar, yurt dışındaki birine yapılan veya ondan gelen ödemeleri ve kriptonun sahibini değiştiren transferleri, değeri 50.000 € üzerindeyse Deutsche Bundesbank’a bildirir (Aralık 2024 bildirim ayına kadar: 12.500 €). Bu, verginin yanında bir istatistik yükümlülüğüdür; para cezası 30.000 € tutarına kadar çıkar. Bir platformda karşı taraf esas alınır, o bilinmiyorsa platformun merkezi; kendi hesap ve cüzdanlarınız arasındaki taşımalar bildirilmez. Yurt dışındaki bir platformda yapılan bir alım satımın bildirilmesi gerekip gerekmediğini Bundesbank’ın açıklamaları belirler: bu hesaplama yalnızca oradaki büyük işlemlere dikkat çeker.',
  },
  'DE.22.3.FREIGRENZE': {
    title: 'Diğer gelirlerin muafiyet sınırı (256 €)',
    summary:
      'Yılın § 22 Nr. 3 kapsamındaki toplam geliri 256 € altındaysa tamamen vergisizdir. 256 € veya üzerinde tutarın tamamı vergiye tabidir. Masraflar (donanım, elektrik, yazılım) düşüldükten sonraki gelir, kripto dışındaki bu tür gelirlerle birlikte sayılır; ikisinin de belirtilmesi gerekir. Kişi başına geçerlidir. Geliri aşan masraflar yalnızca önceki yılın veya sonraki yılların bu türden gelirlerini azaltır.',
  },
  'DE.22.3.ACQUISITION': {
    title: 'Ödüller alım sayılır',
    summary:
      'Gelir olarak alınan coinler, geldikleri gün, gelir olarak vergilenen değerden satın alınmış sayılır. Bir yıllık yeni bir elde tutma süresi başlar.',
  },
  'DE.TRANSFER': {
    title: 'Kendi cüzdanlarınız arasındaki transferler',
    summary:
      'Coinleri kendi kontrolünüzdeki cüzdanlar arasında taşımak satış değildir; bir blokzincirden diğerine geçirmek de öyle (köprü, bridge: Ethereum’dan Arbitrum’a taşınan ETH, ETH olarak kalır). Coinler ilk alış tarihlerini ve maliyetlerini korur. Çıkıştan en fazla iki gün sonra başka bir cüzdana gelen giriş, coinlerin neredeyse tamamı ulaştıysa ve uyan başka bir hareket yoksa aynı coinler sayılır. Bir cüzdandan çıkıp aynı cüzdana geri dönen coinler de ne satılmış ne de alınmış sayılır; aksi belirtilmedikçe bir hafta içinde geri dönen yaklaşık aynı miktar, aynı coinler sayılır.',
  },
  'DE.VALUATION': {
    title: 'Euro değerleri ve fiyat kaynakları',
    summary:
      'Değerler, işlem anındaki kurla euroya çevrilir. Bir alım satımın bir tarafı euro ise o tutar kullanılır. Değilse belgelenmiş bir kaynağın piyasa fiyatı kullanılır (borsa fiyatı; para birimleri için ECB referans kuru). Alımlar ve satışlar için aynı kaynak ve yöntem kullanılır. Bir takasın iki tarafının piyasa değeri birbirinden çok uzaksa fiyatlardan biri büyük olasılıkla başka bir coine aittir; bu netleşene kadar iki taraf için de daha büyük piyasalarda işlem gören coinin fiyatı sayılır.',
  },
  'DE.FOREIGN_CURRENCY': {
    title: 'Yabancı para (USD, …)',
    summary:
      'Yabancı para bakiyeleri de § 23 kapsamında varlıktır: bir yıl veya daha kısa süre elinizde tuttuğunuz USD’yi bozdurmak küçük bir kur kazancı veya zararı doğurabilir. Kripto gibi FIFO ile izlenirler. Anlage SO’da kripto satırlarına değil, “Andere Wirtschaftsgüter” bölümüne yazılırlar. Bu, örneğin bir borsadaki faizsiz bakiyeler ve ödeme hesapları için geçerlidir. Faiz getiren bir döviz hesabındaki kur kazançları sermaye geliridir (§ 20) ve burada hesaplanmaz.',
  },
  'DE.AIRDROP': {
    title: 'Airdroplar',
    summary:
      'Karşılığında hiçbir şey yapmadan aldığınız airdroplar gelir değildir. Maliyetleri 0 € sayılır ve elde tutma süreleri geldikleri gün başlar. Karşılığında bir şey yapmanız gerektiyse (paylaşımlar, görevler, yüklemeler, adresiniz dışında kişisel veriler) airdrop, geldiği andaki değeriyle § 22 Nr. 3 geliridir; bu değer aynı zamanda maliyetidir. Kimin alacağını bir çekiliş belirlediyse, yaptığınız şey ile coinler arasındaki bağ kopar: gelir yoktur. Hesaplama bunu her airdrop için bir kez sorar ve yanıtı belirtir. Karşılığında hiçbir şey yapmadığınız bir airdroptan gelen coinlerin bir yıl içinde satılmasının vergiye tabi olup olmadığı tartışmalıdır: § 23 bir alım gerektirir, BMF yazısı alımı yalnızca bir hizmet karşılığı alınan coinler için sayar ve bedelsiz alınan coinlerde onları verenin alımı esas alınır (Rz. 75). Nürnberg vergi mahkemesi, koşulsuz bir airdroptan gelen coinlerde alım görmedi: o zaman ne kazanç ne zarar sayılır. Ayarlarda diğer görüşü seçmedikçe satış vergiye tabi sayılır; Finanzamt karşısında ihtiyatlı olan taraf budur.',
  },
  'DE.HARD_FORK': {
    title: 'Hard forklar',
    summary:
      'Hard forktan gelen coinler gelir değildir. Ne zaman hesaba geçerlerse geçsinler, fork anında elde olan asıl coinlerin alış tarihlerini devralırlar. Asıl coinlerin maliyeti, fork anındaki piyasa fiyatlarının oranına göre ikisi arasında bölünür; yeni coinin fiyatı yoksa maliyetin tamamı asıl coinlerde kalır.',
  },
  'DE.GIFT': {
    title: 'Hediyeler',
    summary:
      'Hediye vermek veya almak satış değildir. Alan kişi, hediye edenin alış tarihini ve maliyetini devralır; bunları alan kişi girer, farklı zamanlarda alınmış birkaç parça halinde de girilebilir. Girilmezse bu hesaplama 0 € ve geldiği günü kullanır (ihtiyatlı); yabancı parada ise o günkü değerini.',
  },
  'DE.RESIDENCE': {
    title: 'Almanya’ya taşınmak',
    summary:
      'Alman gelir vergisi sizi, Almanya’da yaşadığınız (konutunuzun veya olağan ikametinizin burada olduğu) günden itibaren kapsar. O günden önceki satışlar ve gelirler burada vergilenmez ve hiçbir toplama girmez. Yurt dışında alınan coinler alış tarihlerini ve maliyetlerini korur: elde tutma süresi alıştan itibaren işler ve taşınma anında yeni bir değer belirlenmez (böyle bir değeri yalnızca şirket payları için § 17 bilir). Taşınma yılında, önceki ayların yurt dışı geliri vergi oranını etkileyebilir; kripto kazançlarının buna girip girmediği netleşmiş değildir; hesaplama bu rakamları Alman hukukunun sayacağı biçimde verir. Taşınma gününü ayar olarak belirtin.',
  },
  'DE.23.LIQUIDATION': {
    title: 'Teminatın zorunlu likidasyonu',
    summary:
      'Teminat olarak verilen coinler çok değer kaybederse platform onları satar veya alıkoyar ve borcu bunlarla kapatır; sahibi ne günü ne fiyatı seçer. Bu bir satış mıdır (§ 23)? Taşınmazlar için BFH evet diyor: cebri açık artırma özel satıştır, çünkü sahibi alacaklıya ödeme yaparak bunu önleyebilirdi; neden yapmadığı önemli değildir. Aynısı, likidasyona kadar teminat eklenebilen ve borcun ödenebildiği bir krediye veya marjin hesabına da uyar. Bu yüzden varsayılan olarak coinler, getirdikleri tutara, yani kapattıkları borca satılmış sayılır; bir yıldan uzun süre elde tutulan coinler vergisizdir ve platformun ücreti satış gideridir. Diğer görüş (bir ayar), taşınmazın sahibinin isteği dışında elinden çıktığı ve hiçbir şeyin satılmadığı kamulaştırma kararını izler: ne kazanç ne zarar sayılır. İki karar da taşınmazlarla ilgilidir; kripto varlıklar hakkında bilinen bir karar yoktur ve BFH’nin başka bir dairesinde cebri açık artırmayla ilgili bir dava hâlâ sürüyor (VIII R 25/24). Borcu bu gelirle ödemek, kredinin geri ödenmesidir.',
  },
  'DE.UTILITY_TOKEN': {
    title: 'Utility tokenların kullanılması',
    summary:
      'Utility token, bir şeyi kullanma hakkı veya onu belirli bir ürün ya da hizmetle değiştirme hakkı verir. Tam olarak bunun için geri verilmesi satış değildir: sahibi, tokenın zaten vaat ettiğinden fazlasını almaz. BFH, altını temsil eden bir menkul kıymet için böyle karar verdi; bu, alıştan sonraki bir yıl içinde de geçerlidir. Tokenlar maliyetleriyle birlikte çıkar; ne kazanç ne de zarar doğar. Utility tokenın satılması veya takas edilmesi diğerleri gibi özel bir satıştır; bazı tokenların izin verdiği gibi ödeme aracı olarak harcanması da öyle. Belirleyici olan tokenın adı değil, işlevidir; bitcoin veya ether ile ödeme her zaman satıştır. Bir tokenın ne için çıkarıldığını ne dosya ne de blokzincir gösterir; bu yüzden dayanak, seçtiğiniz türdür: tokenın çıkarılma koşullarını saklayın. Ürüne sonradan ne olduğu burada hesaplanmaz.',
  },
  'DE.LOST': {
    title: 'Kaybolan veya çalınan coinler, iflas, değersiz tokenlar',
    summary:
      'Coin kaybetmek (kaybolan anahtarlar, hack, hırsızlık, dolandırıcılık, iflas eden bir platform) satış değildir: hiçbir şey bir bedel karşılığında devredilmez. Bu yüzden yaygın görüşe göre zarar doğmaz; vergi idaresi 2022 yılında artık satılamayan coinler için böyle yanıt verdi, hiçbir mahkeme karar vermedi. Başka bir görüş, bir yıl veya daha kısa süre elde tutulan coinlerin maliyetini indirir (bir ayar). Daha uzun süre elde tutulan coinler zaten vergisiz olurdu: onların kaybı iki görüşte de sayılmaz. Zarar, başka birine küçük bir bedelle de olsa satışla gerçekleştiğinde kesin olarak sayılır (hisseler için BFH her fiyatı kabul etti; devir gerçek olmalıdır); tokenları bir yakma (burn) adresine göndermek satış değildir. İflas sürecindeki platform: aynı coinlerin geri verilmesi satış değildir, elde tutma süreleri devam eder; para olarak ödemede iki yorum vardır: coinler, süreç açıldığında bir para alacağına dönüştü (o anda elden çıkarma) ya da ödeme bir alacağın geri ödenmesidir (satış yok). İkisi yalnızca bir yıl içinde alınmış coinlerde farklı sonuç verir. Belgeleri saklayın: platformun dökümleri, süreçte bildirilen alacak, ödenen tutar.',
  },
  'DE.PREDICTION': {
    title: 'Tahmin piyasaları',
    summary:
      'Bir tahmin piyasasında bir olayın sonucuna ait paylar alınır; pay, olay gerçekleşirse bir birim öder, gerçekleşmezse hiçbir şey ödemez ve öncesinde satılabilir. Vergi idaresi bunlar hakkında hiçbir şey söylemedi (kripto varlıklara ilişkin BMF yazısı adlarını anmaz) ve hiçbir mahkeme karar vermedi. Üç yorum vardır: paylar diğer kripto varlıklar gibi tokendır, bu yüzden onları satmak veya olay sonuçlanınca bozdurmak özel satıştır (§ 23); diğer tokenlarda olduğu gibi burada varsayılan budur. Ya da pay, ödemesi bir olaya bağlı olan bir vadeli işlemdir, ikili opsiyon gibi (§ 20 Abs. 2 Satz 1 Nr. 3, sermaye geliri). Ya da bir bahistir (Spiel und Wette, § 762 BGB) ve ticari olarak yapılmadıkça hiçbir türden gelir değildir. Birçok dışa aktarım yalnızca pozisyonun sonucunu gösterir: o zaman bu, önceki bir yıl içinde alınmış bir pozisyonun tek bir kapanışı sayılır (olaylara dayalı pozisyonlar nadiren daha uzun sürer), sonucu da kazanç veya zarardır. Verilerde kendileri yer alan paylar (bir cüzdandaki sonuç tokenları) tokendır ve olağan kurallara tabidir.',
  },
  'DE.PAY': {
    title: 'İş karşılığında kriptoyla ödeme (maaş, fatura)',
    summary:
      'İş karşılığında ödeme olarak alınan coinler bu işle edinilir: geldikleri gün piyasa değerinden alınmış sayılırlar, bu değer aynı zamanda maliyetleridir ve bir yıllık yeni bir elde tutma süresi başlar. Ödemenin kendisi bu raporun parçası değildir. İşverenden gelen ödeme ücret geliridir (§ 19 EStG; alındığı andaki piyasa fiyatıyla değerlenir, § 8 Abs. 2 EStG): Almanya’daki bir işveren ücret vergisini keser ve bordroda bildirir; Anlage N’de beyan edilir. Bir işletmenin veya serbest çalışanın işi karşılığındaki ödeme, coinlerin alındığı andaki değeriyle işletme geliridir (§ 15 / § 18 EStG) ve coinler işletmeye aittir. Bu hesaplama, coinlerin alındıkları anda özel mal varlığına çekildiğini varsayar: çekiş, değerinden alım sayılır (§ 23 Abs. 1 Satz 2 EStG). İşletmede kalan coinler, elde tutma süresi olmadan işletmeyle birlikte hesaplanır ve buraya ait değildir. Ara sıra yapılan küçük hizmetler (bounty, görevler) diğer gelir olarak kalır (§ 22 Nr. 3).',
  },
  'DE.TOKEN_MIGRATION': {
    title: 'Token geçişi (migration)',
    summary:
      'Eski bir token sürümünün aynı projenin yeni sürümüyle 1:1 değiştirilmesi vergi açısından nötr sayılır: yeni tokenlar eskilerin alış tarihlerini ve maliyetini korur.',
  },
  'DE.NON_TAXABLE_IN': {
    title: 'Gelir sayılmayan cashback ve diğer girişler',
    summary:
      'Bir alışverişin cashback’i (örneğin kartla) o alışverişin fiyatını düşürür; yaptığınız bir şeyin karşılığı değildir, bu yüzden gelir değildir. Vergiye tabi değil olarak işaretlediğiniz coinler için de aynısı geçerlidir. Geldikleri andaki piyasa değerinden alınmış sayılırlar ve elde tutma süreleri o gün başlar. BMF yazısı coin olarak verilen cashback’ten söz etmez; maliyet 0 € sayılsaydı bir yıl içindeki satış daha yüksek vergilendirilirdi. Yaptığınız bir şey için verilen coinler (görevler, değerlendirmeler, davet) ise diğer gelirdir.',
  },
  'DE.UNKNOWN_DEPOSIT': {
    title: 'Kaynağı bilinmeyen girişler',
    summary:
      'İçe aktardığınız cüzdanlardan biriyle bağlanamayan bir giriş, geldiği gün piyasa değerinden alım sayılır. Coinler içe aktarmadığınız bir cüzdandan geldiyse o cüzdanı içe aktarın; yoksa alış tarihi ve maliyeti yanlış olabilir.',
  },
  'DE.MISSING_HISTORY': {
    title: 'Bilinen varlıktan fazlası satıldı',
    summary:
      'Bir cüzdan, alındığı veya geldiği kaydedilenden daha fazla birim satarsa, eksik birimlerin satış günü 0 € karşılığında edinildiği varsayılır (kripto): en ihtiyatlı varsayım budur ve işaretlenir. Düzeltmek için eksik geçmişi içe aktarın. Yabancı parada kazanç varsayılmaz. Saati aynı olan kayıtların sırası yoktur: birinde eksik olan coinleri bir diğeri getiriyorsa, o kayıt bunu getirenden sonra hesaplanır ve hiçbir şey eksik kalmaz. Yuvarlama farkı (en çok 0,00000001 coin veya bir sentten az) eksik bir alım değildir: en son satılan coinlere maliyetsiz olarak eklenir.',
  },
  'DE.23.MARGIN': {
    title: 'Gerçek coinlerle marjinli işlemler',
    summary:
      'Ödünç para veya ödünç coinlerle spot piyasada coin alıp satmak, diğer alım satımlar gibi sayılır: bir yıllık süreye tabi özel satış, cüzdan başına FIFO (varsayılan). Pozisyonun faizi ve ücretleri, ait olduğu satışların gideridir. Tartışmalıdır: aktarılanlara göre vergi idaresi, borsalardaki marjinli işlemleri fark sözleşmesi, yani sermaye geliri (§ 20 EStG) olarak görme eğilimindedir. Platform yalnızca pozisyonun sonucunu ödüyor veya kesiyorsa coin alınıp satılmaz; böyle sonuçlar diğer türev işlemler gibi sermaye geliridir.',
  },
  'DE.23.SHORT_SALE': {
    title: 'Almadan önce satmak (açığa satış)',
    summary:
      'Ödünç alınan coinleri satmak, almadan önce satmaktır. Böyle bir satış her zaman özel satıştır, elde tutma süresi yoktur. Sonucu, satış bedelinden ödünç coinlerin yerine sonradan alınan coinlerin fiyatı düşülerek bulunur; satışın yapıldığı yıla aittir. Yerlerine konana kadar sonuç açıktır ve 0 € sayılır. Yasa bu durumu açıkça anar; bunu ödünç alınan kriptoya uygulamak bu aracın yorumudur, vergi idaresi görüş bildirmedi.',
  },
  'DE.LOAN': {
    title: 'Kripto kredileri: ödünç almak ve geri ödemek',
    summary:
      'Ödünç alınan coinler aynı türden ve aynı sayıda geri verilmelidir. Onları almak ne gelir ne alımdır, geri vermek satış değildir (varsayılan; Federal Maliye Mahkemesi, BFH, yabancı para kredileri için böyle karar verdi). Üzerine ödenen coinler, yani faiz, piyasa değerinden elden çıkarılmış olur; faizin kendisi otomatik olarak indirilmez. Tartışmalıdır: bazı vergi danışmanları ve başka programlar, almayı piyasa değerinden alım, geri ödemeyi satış sayar; bu, ayarlarda seçilebilir.',
  },
  'DE.RECEIPT_TOKEN': {
    title: 'Makbuz tokenlar, sarılmış tokenlar, teminat',
    summary:
      'Teminat olarak yatırılan veya bir protokole ödünç verilen ve karşılığında aynı coinleri geri veren bir token aldığınız coinler (aETH, cUSDC, WETH) ekonomik olarak sizin kalır: ne satış ne alım vardır; tarih ve maliyet tokenda devam eder ve coinlerle geri döner. Verilenden fazla coin geri gelirse fazlası, piyasa değeriyle gelirdir. Tartışmalıdır: token, alınıp satılabilen bağımsız bir varlıksa bunun takas olduğu savunulur; bu, ayarlarda seçilebilir. Likit staking tokenı (stETH) bunun kapsamında değildir: ETH’yi onunla değiştirmek bir alım satımdır.',
  },
  'DE.LIQUIDITY_POOL': {
    title: 'Likidite havuzları',
    summary:
      'LP token karşılığında bir havuza coin koymak ve geri almak nötrdür: tarih ve maliyet LP tokenlarda devam eder (varsayılan; vergi idaresinin 2026 yılındaki geçici görüşü). Çıkışta havuz genellikle bir coini diğeriyle takas etmiş olur: eksik coinler, fazladan gelenler karşılığında onların piyasa değerinden satılmış sayılır; hiçbir şey eksik değilse fazlası gelirdir (ücretler). Coinleri yalnızca elde tutmaya kıyasla oluşan zarar (“impermanent loss”) bu haliyle indirilemez. Tartışmalıdır: literatürün bir kısmı ve başka programlar iki adımı da takas sayar; bu, ayarlarda seçilebilir.',
  },
  'DE.PROTOCOL': {
    title: 'Bir protokolde kilitli coinler',
    summary:
      'Staking, borç verme, teminat veya havuz için, karşılığında token alınmadan kilitlenen coinler sizin kalır. Onları oraya taşımak ve geri almak ne satış ne alımdır; tarih ve maliyet devam eder, ödünç vermek veya stake etmek bir yıllık süreyi uzatmaz. Bu arada FIFO ile satılmasınlar ve her protokolün getirisi onu ödediği anda sayılsın diye ayrı bir yerde (“cüzdan · DeFi”; verilerin veya sizin belirttiğiniz her protokol için ayrı) tutulurlar. Kesin olarak daha az geri gelirse kalan kaybedilmiştir (kayıp coinler kuralı). BMF yazısı, karşılığında token alınmadan kilitlenen coinlerden söz etmez; bu, ekonomik olarak kime ait kaldıklarından çıkar.',
  },
  'DE.22.3.PROTOCOL': {
    title: 'Protokol ve havuz getirisi',
    summary:
      'Bir protokolün veya havuzun, koyduğunuzdan fazla geri verdiği coinler, coinlerinizi orada bırakmanın getirisidir: borç verme faizi veya staking ödülleri gibi, alındığı andaki piyasa değeriyle diğer gelir. Bu getiri zaten ayrı ödüller olarak içe aktarıldıysa burada fazlalık kalmaz. BMF yazısı protokollerden ve havuzlardan söz etmez; bu, staking ve borç verme hakkında söylediklerini izler.',
  },
  'DE.23.NFT': {
    title: 'NFT’ler',
    summary:
      'NFT almak, satmak ve takas etmek diğer kripto varlıklar gibi sayılır: alış ile satış arasında en fazla bir yıl varsa özel satıştır. Her NFT eşsizdir, bu yüzden her birinin kendi alış fiyatı ve tarihi vardır; FIFO uygulanmaz. Bir NFT’yi kriptoyla ödemek, o kriptonun satışıdır. Piyasa fiyatı yoktur: değeri, karşılığında verilen veya alınandan gelir. Tek fiyata alınan veya satılan birkaç NFT bu fiyatı eşit paylaşır; birkaç coinle ödenen bir NFT, hepsinin toplam değerine mal olur; bir NFT başka bir NFT ile takas edildiyse değerin girilmesi gerekir. Yalnızca gas karşılığında basılan (mint) bir NFT, airdrop gibi bedelsiz alınmıştır: gas onun maliyetidir. Vergi idaresinin yazısı NFT’leri kapsamaz; kendi NFT’lerini üretip satmak ve bunların telif gelirleri (royalty) ticari faaliyet olabilir ve burada ele alınmaz.',
  },
  'DE.23.TOKEN_SALE': {
    title: 'Token satışları ve vesting: şimdi alındı, sonra teslim edildi',
    summary:
      'Bir token satışında (ICO, IDO), bir launchpad üzerinde veya bir vesting planıyla alınan coinler, ödenen bedele alınmıştır. Kriptoyla ödemek takastır: ödenen coinler piyasa değerinden satılmış olur (BMF Rz. 54). Her teslimatın maliyeti bedelden kendi payıdır: bedel (ödemenin ücretiyle birlikte) × teslim edilen coinler ÷ alınan coinler. Her teslimatın elde tutma süresi geldiği anda, yani platformun veya cüzdanın gösterdiği zamanda başlar (BMF Rz. 55); alımın kararlaştırıldığı günden ise yalnızca sözleşme belgeleri o günü kanıtlıyorsa (Rz. 55). Henüz teslim edilmemiş coinler elde değildir ve satılamaz.',
  },
  'DE.20.DERIVATIVES': {
    title: 'Türev işlemler: sermaye geliri (§ 20 EStG)',
    summary:
      'Nakit veya coinle kapatılan futures, süresiz futures (perpetual), opsiyonlar ve CFD’ler vadeli işlemdir (Termingeschäfte). Gerçekleşen sonuçları, yani kapatılan pozisyonların kâr ve zararları özel satış değil, sermaye geliridir: elde tutma süresi yok, muafiyet sınırı yok, 25 % sabit oranlı vergi. Vergi idaresi süresiz sözleşmelere ve onların fonlama (funding) ödemelerine değinmez; çoğu araçta olduğu gibi alınan fonlama kâr, ödenen fonlama pozisyonun zararı sayılır (süresiz sözleşmeler, BMF’nin vadeli işlemler arasında saydığı swaplar gibi işler).',
  },
  'DE.20.SECURITY_TOKEN': {
    title: 'Token biçiminde hisse senetleri ve ETF’ler (§ 20 EStG)',
    summary:
      'Bir hisseyi veya ETF’yi temsil eden token, kripto varlık olarak değil, koşullarına göre ne ise o olarak vergilenir: dayanağını izleyen bir sertifika (örneğin xStocks: İsviçre hukukuna göre sertifikalar, ortaklık hakkı yok) sahibinin bir alacağıdır (sonstige Kapitalforderung), fiyatı izleyen bir sözleşme (örneğin Robinhood hisse tokenları) vadeli işlemdir, token biçimindeki bir pay ise hissedir. AB’nin kripto varlık düzenlemesi (MiCA) finansal araçları kapsam dışında bırakır. Böyle bir tokenı satmanın veya takas etmenin her kazancı ya da zararı sermaye geliridir: elde tutma süresi yok, muafiyet sınırı yok, tasarruf istisnasıyla birlikte 25 % sabit oranlı vergi, zararlar yalnızca sermaye gelirinden mahsup edilir. Onun için ödenen coin olağan biçimde elden çıkarılmış olur (§ 23). Bu tür tokenlar hakkında henüz bir mahkeme kararı veya vergi idaresinin bir açıklaması yoktur; bu hesaplama, adından tanıdığı tokenları böyle sayar ve her birini size sorar. Hissenin kendisindeki zararlar yalnızca hisse kazançlarından mahsup edilebilirdi: bu hesaplanmaz, sertifikalar ve sözleşmeler varsayılır.',
  },
  'DE.20.COSTS': {
    title: 'Türev pozisyonlarının ücretleri',
    summary:
      'İşlem ücretleri ve bir pozisyonla doğrudan ilgili diğer giderler onun sonucunu azaltır. Ödendikleri anda hesaba katılırlar. Başka giderler indirilemez: sermaye gelirine yalnızca tasarruf istisnası uygulanır.',
  },
  'DE.20.SETTLEMENT': {
    title: 'Türev sonucunun ödendiği coinler',
    summary:
      'Coin olarak ödenen kâr (USDT, BTC, …), bu coinlerin piyasa değerinden alımı sayılır ve yeni bir elde tutma süresi başlar. Coin teminatından ödenen zarar veya ücret, bu coinlerin piyasa değerinden elden çıkarılması sayılır: türev zararının yanında teminatın özel satışı (varsayılan; olağan yorum). Vergi idaresi bu konuda karar vermedi; diğer görüş (elden çıkarma yok) ayarlarda seçilebilir.',
  },
  'DE.20.FLAT_TAX': {
    title: 'Sabit oranlı vergi ve beyanname (Anlage KAP)',
    summary:
      'Sermaye geliri 25 % oranında, buna ek olarak verginin 5,5 % kadarı dayanışma vergisiyle (ödüyorsanız kilise vergisiyle de) vergilenir. Yurt dışındaki platformlar Almanya’da vergi kesmez, bu yüzden gelirin Anlage KAP’ta beyan edilmesi gerekir. Kişisel vergi oranınız daha düşükse Finanzamt, başvurunuz üzerine onu uygular (Günstigerprüfung).',
  },
  'DE.20.MONEY_INTEREST': {
    title: 'Euro ve dolar faizi',
    summary:
      'Bir borsanın para için (coinler için değil) ödediği faiz, banka faizi gibi olağan sermaye geliridir. Anlage KAP’a aittir ve bu hesaplamanın parçası değildir; böyle her satır size bildirilir. Coin stake etmenin veya bir hizmetin karşılığında para olarak ödenen ödüller ve bonuslar, coin olarak ödenenler gibi diğer gelirdir (§ 22 Nr. 3).',
  },
  'DE.20.ALLOWANCE': {
    title: 'Tasarruf istisnası (Sparer-Pauschbetrag)',
    summary:
      'Sermaye gelirinden yılda 1.000 € istisna düşülür (2022 yılına kadar 801 €; kişi başına). Bu tutar tüm sermaye gelirleriniz için ortaktır (faiz, temettü, fonlar, hisseler ve türev işlemler) ve yalnızca tüm zararlar mahsup edildikten sonra kalan pozitif tutara uygulanır. Bankalar bunun bir kısmını zaten kullanmış olabilir (Freistellungsauftrag).',
  },
  'DE.20.LOSSES': {
    title: 'Sermaye geliri zararları',
    summary:
      'Sermaye zararları önce aynı yılın sermaye gelirinden (hisse satışı zararları yalnızca hisse kazançlarından) mahsup edilir, ardından önceki yıllardan devreden zararlar mahsup edilir; kalanı süre sınırı olmadan sonraki yıllara devredilir. Başka gelirleri azaltamaz ve önceki yıla taşınamazlar. Vadeli işlem zararları için eski sınır (yılda 20.000 €, yalnızca vadeli işlem kazançlarına karşı), Jahressteuergesetz 2024 ile henüz kesinleşmemiş tüm durumlar için kaldırıldı. Federal Anayasa Mahkemesi, hisse zararlarının ayrı tutulmasını 17.11.2026 tarihinde anayasaya aykırı buldu (2 BvL 3/21); kural yeni bir yasaya kadar, en geç 31.12.2027 tarihine kadar geçerlidir.',
  },
  'DE.JOINT.SALES': {
    title: 'Birlikte vergilendirilen eşler: özel satışlar ve diğer gelirler',
    summary:
      'Birlikte vergilendirilen eşler ve kayıtlı partnerler tek bir beyanname verir, ama önce her birinin geliri ayrı belirlenir. Her birinin kendi muafiyet sınırları vardır (özel satışlar, diğer gelirler); birinin kullanmadığı kısım diğerine yaramaz. Birinin özel satış zararı, diğerinin vergiye tabi kazancını azaltır; o kazanç sınırın altında kaldığı için zaten vergisizse azaltmaz. Başka yılların zararları önce zararı eden eşin kazancını, sonra diğerininkini azaltır. Eşlerin ayrı vergilendirildiği bir önceki yıla, yalnızca birlikte vergilendirilen yılda mahsup edilmeyen kısım geri taşınır ve yalnızca kişinin kendi kazancından düşülür. İkisi için, her birine bir sütun ayrılmış tek bir Anlage SO vardır.',
  },
  'DE.JOINT.CAPITAL': {
    title: 'Birlikte vergilendirilen eşler: sermaye geliri',
    summary:
      'Birlikte vergilendirilen eşler yılda 2.000 € tutarındaki tek bir tasarruf istisnasını paylaşır (2022 yılına kadar 1.602 €): yarısı birinin, yarısı diğerinindir ve birinin ihtiyaç duymadığı kısım öbürüne geçer. Bundan sonra birinin zararı, diğerinin aynı yılki sermaye gelirini azaltır (2022 yılından beri). Yalnızca hâlâ kalan kısım, zararı eden eş tarafından sonraki yıllara devredilir. Her biri kendi Anlage KAP formunu verir.',
  },
  'DE.REFORM_2027': {
    title: '2027 yılından itibaren planlanan reform (tasarı, yasa değil)',
    summary:
      '30.09.2026 tarihli bir yasa tasarısı (kabul edilmedi; henüz bakanlar kurulu kararı da yok), 01.01.2027 tarihinden itibaren edinilen kriptoyu (“yeni varlıklar”) sermaye geliri olarak vergilendirmeyi öngörüyor: elde tutma süresi ne olursa olsun her kazanca 25 % sabit oranlı vergi, 1.000 € muafiyet sınırı yerine tasarruf istisnası; zararlar yalnızca sermaye gelirine karşı. 31.12.2026 tarihine kadar edinilen coinlerde bugünkü kurallar geçerli kalır (§ 23, bir yıldan sonra vergisiz). 2027 yılından itibaren alınan staking ve borç verme ödülleri sermaye geliri olur; airdrop ve bounty 0 € ile alınmış sayılır ve satışta vergilenir. Bir cüzdanın eski ve yeni coinleri FIFO sırasıyla çıkar (tasarı, sırayı sonraki bir yönetmeliğe bırakır). Yalnızca ayarlarda açarsanız uygulanır.',
  },
  'DE.AO.153': {
    title: 'Verilmiş bir beyannameyi düzeltmek (§ 153 AO)',
    summary:
      'Beyannameyi verdikten sonra, tahakkuk süresi dolmadan önce (genellikle beyannamenin verildiği yılın sonundan itibaren dört yıl), beyannamenizin yanlış veya eksik olduğunu ve verginin bu yüzden düşük belirlendiğini ya da belirlenebileceğini fark ederseniz, bunu gecikmeden Finanzamt’a bildirmeniz ve düzeltmeniz gerekir. Bunu yapmamak vergi kaçırma (§ 370 AO) sayılabilir. Lehinize bir değişiklik, vergi tahakkuk bildiriminden (Steuerbescheid) itibaren bir ay içinde itirazla (Einspruch), sonrasında ise yalnızca yasanın öngördüğü durumlarda (§§ 172 ff. AO) mümkündür. Hesaplama bunu uygulamaz: verdiğiniz rakamları güncel olanlarla karşılaştırın.',
  },
};
