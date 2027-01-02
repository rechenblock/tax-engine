import type { AdvisedWay, WayId } from '../compare/types.js';
import { Decimal, isFiat, type TxLabel } from '../model/index.js';
import { DAY, movedOf, percent, priceMoment, shareOf, taxablePart, type Messages } from './messages.js';
import type { ConfirmedAssumption } from '../types.js';

/**
 * Turkish message catalog. Typed as `Messages`, so every key of the English
 * catalog must exist here with the same parameters. German legal terms stay
 * in brackets where users need them for the forms. Terms and style, above all
 * no suffix on a filled-in value: docs/TURKISH.md.
 */

const CATEGORY = {
  staking: 'Staking ödülü',
  interest: 'Borç verme faizi',
  mining: 'Madencilik ödülü',
  masternode: 'Masternode veya kendi doğrulayıcı ödülü',
  bounty: 'Bounty',
  cashback: 'Cashback',
  defi: 'Protokol veya havuz getirisi',
  other: 'Diğer gelir',
} as const;

/** Display names of transaction labels (`TxLabel`). */
export const TX_LABEL_NAMES_TR: Record<TxLabel, string> = {
  'trade': 'Alım satım / takas',
  'transfer': 'Transfer (kendi cüzdanlarım)',
  'token-migration': 'Token geçişi (migration)',
  'margin-trade': 'Marjinli işlem (gerçek coin)',
  'liquidation': 'Likidasyon (zorunlu satış)',
  'receipt-token': 'Coin yerine token (WETH, aETH)',
  'liquidity-pool': 'Likidite havuzu (LP token)',
  'deposit': 'Başka bir cüzdandan giriş',
  'non-taxable-in': 'Bankadan veya kişiden / gelir değil',
  'airdrop': 'Airdrop',
  'hard-fork': 'Hard fork',
  'staking': 'Staking ödülü',
  'interest': 'Alınan faiz',
  'mining': 'Madencilik ödülü',
  'masternode': 'Masternode veya kendi doğrulayıcı ödülü',
  'bounty': 'Bounty / tavsiye bonusu',
  'cashback': 'Cashback',
  'income-other': 'Diğer gelir',
  salary: 'Maaş (ücret geliri)',
  'business-income': 'İşletme geliri',
  'gift-in': 'Alınan hediye',
  'withdrawal': 'Başka bir cüzdana çıkış',
  'non-taxable-out': 'Bankaya para / satış değil',
  'payment': 'Ödeme (harcandı)',
  'fee': 'İşlem ücreti',
  'gift-out': 'Verilen hediye',
  'redeemed': 'Utility token kullanıldı',
  'lost': 'Kaybedildi / çalındı',
  'loan-received': 'Alınan kredi',
  'loan-repaid': 'Geri ödenen kredi',
  'defi-deposit': 'Staking’e, ödünç veya sözleşmeye verildi (token yok)',
  'defi-withdrawal': 'Staking’den, ödünçten veya sözleşmeden geri alındı',
  'margin-fee': 'Marjin faizi / ücreti',
  'derivative-profit': 'Türev işlem kârı',
  'derivative-loss': 'Türev işlem zararı',
  'derivative-fee': 'Türev işlem ücreti',
  'prediction-profit': 'Tahmin piyasası kârı',
  'prediction-loss': 'Tahmin piyasası zararı',
  'unsupported': 'Başka bir şey (hesaplanmaz)',
};

/** 4 saniye, 12 dakika, 1 sa 5 dk */
const after = (seconds: number) =>
  seconds < 60 ? `${seconds} saniye` : seconds < 3600 ? `${Math.round(seconds / 60)} dakika` : seconds < 2 * DAY ? `${Math.floor(seconds / 3600)} sa ${Math.round((seconds % 3600) / 60)} dk` : `${Math.round(seconds / DAY)} gün`;

const PRICE_METHODS: Record<string, string> = {
  'hourly-close': 'saatlik kapanış fiyatı',
  'daily-close': 'günlük kapanış fiyatı',
  'reference-rate': 'referans kuru',
  peg: '1:1 sabit kur (borsa fiyatı olmayan stablecoin)',
  manual: 'elle girilen fiyat',
};

/** The file's own word for a row, where it has one. */
const inFile = (rawLabel: string) => (rawLabel ? ` (dosyada: “${rawLabel}”)` : '');


const TAXABLE = { taxable: 'vergiye tabi', loss: 'mahsup edilebilir zarar', stays: 'değişmeden', immaterial: '1 € altında, beyannameyi etkilemez' };

export const tr: Messages = {
  /* valuation ------------------------------------------------------------- */
  'source.manualEntry': (p) => `Elle girdiniz (${p.wallet}), içe aktarılan bir dosyadan gelmiyor${p.note ? `; not: “${p.note}”` : ''}.`,
  'correction.label': (p) =>
    `Türünü siz değiştirdiniz: “${TX_LABEL_NAMES_TR[p.from]}” olarak içe aktarıldı${inFile(p.rawLabel)}, “${TX_LABEL_NAMES_TR[p.to]}” olarak hesaplandı.`,
  'order.sameMoment': () =>
    'Verilerinizde bu kaydın saati başka kayıtlarla aynı ve hangisinin önce olduğu yazmıyor. Coinleri getiren kayıttan sonra hesaplandı.',
  'correction.time': (p, f) =>
    `Saati siz düzelttiniz: kayıtta ${f.date(p.recordedDate)} ${p.recordedTime}, hesapta ${p.correctedDate === p.recordedDate ? '' : `${f.date(p.correctedDate)} `}${p.correctedTime}, yani ${after(Math.abs(p.seconds))} ${p.seconds < 0 ? 'daha erken' : 'daha geç'}${p.reason ? `; gerekçe: “${p.reason}”` : ' (iki kaydın saatleri birbirini tutmuyor)'}.`,
  'correction.fee': (p, f) =>
    `Ücreti siz düzelttiniz: ${p.recorded ? `kayıtta ${f.amount(p.recorded)}` : 'kayıtta ücret yok'}, ${p.corrected ? `hesapta ${f.amount(p.corrected)}` : 'ücretsiz hesaplandı'}${p.reason ? `; gerekçe: “${p.reason}”` : ''}.`,
  'correction.replaces': (p, f) =>
    `Hesaba katılmayan, içe aktarılmış bir işlemin yerine geçer: ${f.date(p.date)} ${p.time}, “${p.wallet}”, ${movedOf(p, f, 'ücret')} (${p.file}, satır ${p.line})${p.reason ? `; gerekçe: “${p.reason}”` : ''}.`,
  'correction.transferLinked': () => 'Kendi cüzdanlarınız arasında tek bir transfer olarak siz bağladınız.',
  'correction.airdropService': () =>
    'Bu airdrop için bir şey yaptığınızı belirttiniz (görevler, paylaşımlar, adres dışında kişisel veriler): bir hizmet karşılığında alınmış sayılır.',
  'neutral.airdropAnswerNothing': () => 'Bu airdrop için hiçbir şey yapmadığınızı belirttiniz: kendiliğinden veya bir coini elinizde tuttuğunuz için geldi.',
  'neutral.airdropAnswerRaffle': () =>
    'Bu airdrop için bir şey yaptığınızı, ama kimin alacağını şansın (bir çekilişin) belirlediğini belirttiniz: hizmet karşılığı olmadan alınmış sayılır.',
  'issue.airdropQuestion': (p, f) => `“${p.wallet}” cüzdanına airdrop: ${f.amount(p.amount)}, geldiği andaki değeri ${f.eur(p.value)}. Bunun için bir şey yaptınız mı?`,
  'issue.assumedNoService': () => 'Varsayım: sizin bir hizmetiniz olmadan alındı; gelir değildir, maliyeti 0 €.',
  'advice.airdropQuestion': () =>
    'Hangisinin doğru olduğunu belirtin: hiçbir şey; bir şey (görevler, paylaşımlar, kişisel veriler); ya da bir şey, ama çekiliş belirledi. Bir şey yaptıysanız, geldiği andaki değeriyle gelirdir.',
  'impact.airdropService': (p, f) => `Bunun için bir şey yaptıysanız, ${p.year} yılında ${f.eur(p.value)} tutarında gelirdir ve maliyeti 0 € yerine bu değer olur.`,
  'issue.securityToken': (p) =>
    `${p.asset} bir kripto varlık değil, token biçiminde bir menkul kıymettir: ${{ certificate: 'dayanağını birebir izleyen bir sertifika (tracker)', derivative: 'bir türev sözleşmesi', share: 'bir pay senedi' }[p.kind]}. İhraç eden: ${p.issuer}, dayanağı: ${p.underlying}.`,
  'issue.securityAssumed': () => 'Menkul kıymet sayıldı: satışından veya takasından doğan her kazanç ya da zarar sermaye geliridir (§ 20), elde tutma süresi yoktur.',
  'advice.securityToken': () => 'Aslında bir kripto varlıksa bunu belirtin: o zaman satışları, elde tutma süresi olan özel satış sayılır.',
  'impact.securityToken': () =>
    'Kripto varlıksa kazançları sermaye geliri değildir: bir yıl veya daha kısa süre elde tutulanlarda özel satış (§ 23) sayılır, diğerlerinde vergisizdir.',
  'impact.securityNotSold': () => 'Henüz satılmadı: yanıt şimdilik hiçbir rakamı değiştirmiyor.',
  'correction.spam': (p, f) => `Burada ${f.amount(p.amount)} hareket etti: spam olarak işaretlediğiniz bir coin, hesaba katılmadı. Yalnızca başka bir coinle ödenen ağ ücreti sayılır.`,
  'correction.transferRejected': (p, f) =>
    `“${p.wallet}” cüzdanındaki ${f.date(p.date)} tarihli işlemle (${f.amount(p.amount)}) kurulan otomatik bağlantıyı reddettiniz: ikisi tek bir transfer sayılmaz.`,
  'valuation.eur': (p, f) => `Euro değeri ${f.eur(p.eur)}, doğrudan işlemin euro tutarından alındı (${f.amount(p.amount)}).`,
  'valuation.manual': (p, f) => 
    `${f.amount(p.whole ?? p.amount)} için euro değeri elle girildi: ${f.eur(p.wholeEur ?? p.eur)}${p.reason ? `; gerekçe: “${p.reason}”` : ''}${p.whole ? `; bunun ${f.amount(p.amount)} için olan payı: ${f.eur(p.eur)}` : ''}.`,
  'valuation.market': (p, f) =>
    `${f.amount(p.amount)} × ${f.price(p.unitPrice)} = ${f.eur(p.eur)} — fiyat: ${p.pair}, ${PRICE_METHODS[p.method] ?? p.method}, kaynak ${p.provider} (${priceMoment(p.at)})${p.note ? `; ${p.note}` : ''}${p.quietSince ? `; orada ${priceMoment(p.quietSince)} tarihinden beri işlem yapılmadı` : ''}` +
    (!p.check
      ? p.chosen === 'primary'
        ? '; siz onayladınız'
        : ''
      : p.chosen === 'check'
        ? `; ${p.check.provider} kaynağındaki ${p.check.pair} fiyatı (${f.price(p.check.unitPrice)}) yerine bunu siz seçtiniz`
        : p.chosen === 'primary'
          ? `; ${p.check.provider} kaynağında ${p.check.pair} fiyatı ${f.price(p.check.unitPrice)} olduğu halde (${percent(p.check.deviation, f)}) siz onayladınız`
          : `; ${p.check.provider} kaynağındaki ${p.check.pair} fiyatıyla karşılaştırıldı: ${f.price(p.check.unitPrice)} (${percent(p.check.deviation, f)})`) +
    (p.standsFor ? `; 1 ${p.amount.asset}, geri verdiği ${f.amount(p.standsFor)} üzerinden değerlendi` : '') +
    '.',
  'valuation.manualPrice': (p, f) =>
    `${f.amount(p.amount)} × ${f.price(p.unitPrice)} = ${f.eur(p.eur)} — ${priceMoment(p.at)} ile başlayan saat için ${p.amount.asset} fiyatını siz girdiniz${p.note ? `: ${p.note}` : ''}.`,
  'valuation.missing': (p, f) => `${f.amount(p.amount)} için fiyat bulunamadı: değeri 0 € sayıldı.`,

  /* disposals ------------------------------------------------------------- */
  'disposal.sale': (p, f) => `${f.date(p.date)} tarihinde “${p.wallet}” cüzdanında ${f.amount(p.amount)} satıldı${p.received ? `, karşılığında ${f.amount(p.received)} alındı` : ''}.`,
  'disposal.swap': (p, f) => `${f.date(p.date)} tarihinde “${p.wallet}” cüzdanında ${f.amount(p.amount)} takas edildi${p.received ? `, karşılığında ${f.amount(p.received)} alındı` : ''}.`,
  'disposal.payment': (p, f) => `${f.date(p.date)} tarihinde “${p.wallet}” cüzdanından ${f.amount(p.amount)} ile ödeme yapıldı.`,
  'disposal.fee': (p, f) => `${f.date(p.date)} tarihinde “${p.wallet}” cüzdanından ${f.amount(p.amount)} ücret ödendi.`,
  'disposal.settlement': (p, f) =>
    `${f.date(p.date)} tarihinde “${p.wallet}” cüzdanındaki teminattan, bir türev işlem zararını veya ücretini karşılamak için ${f.amount(p.amount)} verildi.`,
  'disposal.liquidation': (p, f) =>
    `${f.date(p.date)} tarihinde platform, bir borcu kapatmak için “${p.wallet}” cüzdanından ${f.amount(p.amount)} aldı (likidasyon)${p.received ? `; karşılığı ${f.amount(p.received)} oldu` : ''}.`,
  'disposal.liquidationRule': () =>
    'Zorunlu satış, diğer satışlar gibi sayılır (§ 23 EStG): coinlerin sahibi teminat ekleyerek veya borcu ödeyerek bunu önleyebilirdi. Tartışmalıdır, kripto varlıklar için bir mahkeme kararı yoktur (ayar: diğer görüş).',
  'liquidation.price': () =>
    'Alınan coinler için de onların getirdiği tutar için de platformun belirlediği fiyat geçerlidir. Piyasa fiyatlarıyla, piyasanın altındaki bir likidasyon iki kez zarar sayılırdı.',
  'liquidation.marketValue': () =>
    'Veriler, platformun bu coinleri hangi değerden saydığını söylemiyor; o andaki piyasa değeri kullanıldı. Likidasyon fiyatı farklı olabilir.',
  'neutral.liquidation': () =>
    'Satış sayılmadı: coinler sahibinin isteği dışında alındı, bu yüzden ne kazanç ne zarar doğar (ayar: diğer görüş). Finanzamt bunu, cebri açık artırmada olduğu gibi, bir satış olarak görebilir.',
  'issue.liquidation': (p, f) =>
    `${f.date(p.date)} tarihinde platform, bir borcu kapatmak için “${p.wallet}” cüzdanından ${f.amount(p.amount)} aldı. Satış sayıldı; vergiye tabi sonucu: ${f.eur(p.gainEur)}.`,
  'advice.liquidationValue': () => 'Platformun likidasyon kaydında, coinlerin ne kadar borcu kapattığı yazar. Bu tutarı işlemin değeri olarak girin.',
  'advice.liquidationView': () => 'Diğer görüş, tüm likidasyonlar için geçerli bir ayardır; rapor hangisinin seçildiğini belirtir.',
  'issue.otherView': (p) =>
    p.view === 'loan'
      ? `${p.count} işlem kripto kredilerine ait. Ödünç almak alım, geri ödemek satış sayılmaz. Bu tartışmalıdır: başka bir görüş, bunları piyasa değerinden alım ve satış olarak görür.`
      : `${p.count} işlem bir likidite havuzuna coin koyuyor veya oradan çıkarıyor. İkisi de nötr sayılır; yalnızca havuzun takas ettiği kısım satıştır. Bu tartışmalıdır: başka bir görüş, iki adımın her birini takas olarak görür.`,
  'advice.otherView': (p) => `Diğer görüş, tüm ${p.view === 'loan' ? 'krediler' : 'likidite havuzları'} için geçerli bir ayardır; rapor hangisinin seçildiğini belirtir.`,
  'impact.otherView': (p) =>
    `Aynı veriler, ${p.view === 'loan' ? 'ödünç alma alım, geri ödeme satış' : 'havuza giriş ve çıkış takas'} sayılarak bir kez daha hesaplandı:`,
  'impact.liquidation': (p, f) => `Diğer görüşe göre bu sonuç (${f.eur(p.gain)}) ${p.year} yılında hesaba katılmazdı.`,
  'disposal.lost': (p, f) => `${f.date(p.date)} tarihinde “${p.wallet}” cüzdanından ${f.amount(p.amount)} kaybedildi: karşılığında hiçbir şey gelmedi.`,
  'disposal.position': (p, f) => `“${p.wallet}” cüzdanındaki bir tahmin piyasası pozisyonu ${f.date(p.date)} tarihinde kapandı.`,
  'disposal.lostRule': () =>
    '0 € karşılığında elden çıkarma sayıldı; bu yüzden bir yıl veya daha kısa süre elde tutulan coinler zarar yazar (ayar: diğer görüş). Yaygın görüş ve vergi idaresi, coin kaybında bir satış görmez ve hiçbir şey indirmez; Finanzamt bu zararı kabul etmeyebilir.',
  'disposal.settlementRule': () => 'Bir borcu coinlerle kapatmak, onlarla ödeme yapmak gibi sayılır: coinler piyasa değerinden elden çıkarılmış olur (§ 23 EStG; ayar).',
  'disposal.saleRule': () => 'Kripto satmak veya kriptoyla ödeme yapmak özel satış işlemidir (§ 23 EStG).',
  'disposal.swapRule': (p, f) =>
    `Takas, verilen coinlerin satışı${p.received ? ` ve ${f.amount(p.received)} alımı` : ''} sayılır. Satış bedeli, karşılığında alınanın piyasa değeridir.`,
  'disposal.yearOfReceipt': (p, f) =>
    `${f.amount(p.proceeds)} ancak ${f.date(p.received)} tarihinde geldi. Bir satış, bedelinin alındığı yılda sayılır: kazanç veya zarar, alış maliyeti ve ücretlerle birlikte ${p.soldYear} yılına değil ${p.taxYear} yılına aittir. Elde tutma süresi yine satış günü biter.`,
  'disposal.feeRule': () => 'Ücreti coinlerle ödemek, bu coinlerin piyasa değerinden elden çıkarılması sayılır.',
  'disposal.maybeBusiness': (p, f) =>
    `Bunların ${f.amount(p.amount)} kadarı madencilikten veya kendi node’unuzdan (düğüm) geldi. Bu bir işletmeyse bunlardan doğan sonucun tamamı (${f.eur(p.gain)}) elde tutma süresi ve muafiyet sınırı olmadan orada vergiye tabidir.`,
  'disposal.fees': (p, f) => `Satış giderleri (Werbungskosten) kazancı azaltır: ${f.eur(p.fees)}.`,
  'disposal.missingHistory': (p, f) =>
    `Verilerinize göre bu satıştaki ${f.amount(p.amount)} “${p.wallet}” cüzdanında hiç alınmamış, oraya hiç gelmemiş. Varsayım: satış günü 0 € karşılığında edinildi (vergiye tabi). Düzeltmek için eksik geçmişi içe aktarın.`,
  'disposal.heldLess': (p, f) =>
    `“${p.wallet}” cüzdanında satılandan ${f.amount(p.amount)} az vardı. Bunun değeri bir sentten düşük; kayıtlar tutarları farklı yuvarlayınca böyle olur: fark, en son kullanılan coinlere maliyetsiz olarak eklenir.`,
  'disposal.noRate': (p, f) =>
    `${f.amount(p.amount)} için geldiği günün kuru bilinmiyor. Varsayım: bu kısımda kur kazancı yok.`,
  'disposal.missingHistoryFiat': (p, f) => `“${p.wallet}” için verilerinizde ${f.amount(p.amount)} bulunamadı. Varsayım: bu kısımda kur kazancı yok.`,
  'disposal.ownMoney': (p, f) =>
    `${f.amount(p.amount)}, “${p.wallet}” hesabından değil, verilerdeki hesapların dışından geldi. Bu paranın kaça mal olduğu bilinmiyor. Varsayım: bu kısımda kur kazancı yok.`,
  'disposal.fifo': (p) =>
    `Satılan birimler, ${p.wallet ? `“${p.wallet}” cüzdanında` : 'tüm cüzdanlarda (ortak havuz)'} hâlâ duran ${p.lots === 1 ? 'en eski alımdan' : `en eski ${p.lots} alımdan`} gelir (ilk giren ilk çıkar).`,
  'disposal.poolShare': (p) =>
    `${p.asset}, karşılığında likidite havuzuna konan bütün coinleri temsil eder: her parçası, bu coinlerin her alımından aynı payı götürür; önce en eski yatırım gelir.`,
  'disposal.forkedCost': (p, f) =>
    `${f.date(p.date)} tarihli hard fork nedeniyle bu satıştaki ${p.asset} alındığından daha düşük maliyetli sayılır: maliyetin ${shareOf(p.share, f)} kadarı, karşılığında gelen ${p.coin} birimlerine geçti.`,
  'disposal.result': (p, f) =>
    `Kazanç = ${f.eur(p.proceeds)} satış bedeli − ${f.eur(p.cost)} alış maliyeti − ${f.eur(p.fees)} ücret = ${f.eur(p.gain)}. ` +
    (p.capitalLots === p.lots
      ? `Tüm birimler yeni varlık → ${f.eur(p.capitalGain)} özel satış değil, sermaye geliri (§ 20).`
      : p.capitalLots > 0
        ? `${f.eur(p.capitalGain)} yeni varlıklardan (sermaye geliri, § 20), ${f.eur(p.taxableGain)} bir yıl veya daha kısa süre elde tutulan birimlerden (§ 23), ${f.eur(p.taxFreeGain)} daha uzun süre elde tutulan birimlerden (vergisiz) geliyor.`
        : p.taxableLots === 0
          ? 'Tüm birimler bir yıldan uzun süre elde tutuldu → vergisiz.'
          : p.shortLots === p.lots
            ? `Tüm birimler alınmadan önce satıldı → ${f.eur(p.taxableGain)} § 23 kapsamında sayılır.`
            : p.taxableLots === p.lots
              ? `Tüm birimler bir yıl veya daha kısa süre elde tutuldu → ${f.eur(p.taxableGain)} § 23 kapsamında sayılır.`
              : `${f.eur(p.taxableGain)} bir yıl veya daha kısa süre elde tutulan birimlerden (vergiye tabi), ${f.eur(p.taxFreeGain)} daha uzun süre elde tutulan birimlerden (vergisiz) geliyor.`),
  'disposal.capitalPart': (p, f) =>
    `${p.lots} lot 01.01.2027 tarihinde veya sonrasında edinildi: planlanan reforma göre (tasarı, ayarlarda açık) bunların kazancı (${f.eur(p.gain)}) sermaye geliridir; elde tutma süresi ne olursa olsun sabit oranla vergilenir ve özel satışların muafiyet sınırına girmez.`,

  /* holding period -------------------------------------------------------- */
  'holding.within': (p, f) =>
    `Alış ${f.date(p.acquired)}, satış ${f.date(p.disposed)} (${p.days} gün): ${f.date(p.periodEnd)} tarihinde biten bir yıllık elde tutma süresinin içinde → vergiye tabi.`,
  'holding.outside': (p, f) => `Alış ${f.date(p.acquired)}, satış ${f.date(p.disposed)} (${p.days} gün): ${f.date(p.taxFreeFrom)} tarihinden itibaren vergisiz.`,
  'holding.newHolding': (p, f) =>
    `${f.date(p.acquired)} tarihinde edinildi (${p.days} gün elde tutuldu), yani ${f.date(p.from)} tarihinde veya sonrasında: planlanan reforma göre (tasarı, yasa değil) yeni varlık. Kazancı, elde tutma süresi ne olursa olsun sermaye geliridir (§ 20).`,
  'holding.security': (p) =>
    `${p.answered ? `${p.asset} için token biçiminde menkul kıymet olduğunu belirttiniz` : `${p.asset} token biçiminde bir menkul kıymettir`} (${p.days} gün elde tutuldu): kazancı sermaye geliridir (§ 20); menkul kıymetlerde elde tutma süresi yoktur.`,
  'holding.beforeResidence': (p, f) =>
    `${f.date(p.disposed)} tarihinde, yani Almanya’da mukim olmanızdan (${f.date(p.residentSince)}) önce satıldı: Almanya’da vergilenecek gelir değildir. Daha önce alınan coinler alış tarihlerini ve maliyetlerini korur.`,
  'income.beforeResidence': (p, f) =>
    `${f.date(p.date)} tarihinde, yani Almanya’da mukim olmanızdan (${f.date(p.residentSince)}) önce alındı: Almanya’da vergilenecek gelir değildir, hiçbir toplama girmez.`,
  'report.beforeResidence': (p, f) =>
    `Almanya’da mukim olduğunuz ${f.date(p.since)} tarihinden önce: elde tutma süresi içindeki satışlar net ${f.eur(p.sales)}, diğer gelirler ${f.eur(p.income)}, sermaye geliri ${f.eur(p.capital)}. Bu yılın hiçbir toplamına girmezler.`,
  'report.beforeResidenceRate': () =>
    'Taşınma yılında, önceki aylarda yurt dışında elde edilen gelir vergi oranını etkileyebilir (Progressionsvorbehalt, § 32b Abs. 1 Satz 1 Nr. 2 EStG); kripto kazançlarının burada yurt dışı geliri sayılıp sayılmadığı netleşmiş değildir.',
  'report.beforeResidenceEarlier': () => "Bu yıl Almanya’da yaşamıyordunuz: bu satışlar ve bu gelirler burada vergilenmez.",
  'holding.airdropNotTaxable': (p, f) => `${f.date(p.acquired)} tarihinde satın alınmadan, airdrop ile geldi: satışı vergiye tabi sayılmaz (ayar).`,

  /* trades & fees --------------------------------------------------------- */
  'trade.feeInGivenAsset': (p, f) =>
    `İşlem ücreti (${f.amount(p.fee)}, ${f.eur(p.feeEur)}) verilen coinle ödendi: bu birimler diğerleriyle birlikte satılmış sayılır, değerleri satış bedeline eklenir.`,
  'trade.feeInReceivedAsset': (p, f) => `İşlem ücreti (${f.amount(p.fee)}, ${f.eur(p.feeEur)}) alınan coinlerden kesildi.`,
  'fee.beyondArrival': (p, f) =>
    `Ücret (${f.amount(p.fee)}) gelen tutardan (${f.amount(p.arrived)}) yüksek: geri kalan ${f.amount(p.rest)} daha önce elde tutulan coinlerden alındı.`,
  'trade.nothingLeft': (p, f) =>
    `Ücret, satın alınan ${f.amount(p.amount)} tutarının tamamını aldı: hiçbir şey edinilmedi ve ödenen ${f.eur(p.spent)} hiçbir coinin maliyeti değildir.`,
  'fee.euroNotDeducted': (p, f) =>
    `Bunun ücreti olan ${f.amount(p.fee)} ne bir satışa ne bir alıma aittir: hiçbir kazancı azaltmaz ve hiçbir maliyete eklenmez.`,
  'trade.feeSeparate': (p, f) => `İşlem ücreti: ${f.amount(p.fee)} = ${f.eur(p.feeEur)}.`,
  'trade.feeOfSale': (p) => `Bu, ${p.asset} satışının gideridir ve bu satışın kazancını azaltır.`,
  'trade.feeOfPurchase': (p) => `Bu, ${p.asset} alış maliyetinin parçasıdır; burada değil, satıldığında hesaba katılır.`,
  'fee.margin': () => 'Bir marjin pozisyonunun faizi veya ücreti.',
  'fee.network': () => 'Coinleri taşımak için ödenen ağ ücreti.',
  'fee.trade': () => 'Bir alım satımın başka bir coinle ödenen ücreti.',

  /* transfers & neutral events -------------------------------------------- */
  'transfer.moved': (p, f) =>
    `“${p.from}” cüzdanından “${p.to}” cüzdanına ${f.amount(p.amount)} taşındı` +
    (p.lots > 0 && p.oldest && p.newest
      ? ` — ${p.oldest === p.newest ? `${f.date(p.oldest)} tarihinde` : `${f.date(p.oldest)} ile ${f.date(p.newest)} arasında`} alınan ${p.lots} lot, ilk alış tarihleri ve maliyetleriyle birlikte taşındı.`
      : '.'),
  'transfer.late': (p, f) =>
    `Coinler çıkıştan ${f.num(p.hours)} saat sonra geldi. Varsayım: bunlar aynı coinler; miktar uyuyor ve verilerde uyan başka bir hareket yok.`,
  'transfer.stillUnderway': (p, f) =>
    `Bunların ${f.amount(p.amount)} kadarı hâlâ yoldaydı: transfer kayıtlarına göre “${p.wallet}” cüzdanına ancak ${after(p.seconds)} sonra ulaştılar. Cüzdanda başka coin olmadığından ulaşmış sayılırlar.`,
  'transfer.cameBack': (p, f) =>
    `${f.amount(p.amount)}, ${f.date(p.left)} tarihinde “${p.wallet}” cüzdanından çıktı ve ${f.date(p.back)} tarihinde alış tarihleri ve fiyatlarıyla geri geldi. Bu arada cüzdanda değildi: orada satılan hiçbir şey bunlardan değildi.`,
  'transfer.restOutside': (p, f) =>
    `Gönderilen: ${f.amount(p.sent)}, ulaşan: ${f.amount(p.received)}. Eksik kısım (${f.amount(p.rest)}) bir ağ ücretinden çok daha fazla: hâlâ coinlerin gönderildiği yerde veya başka bir yerdedir.`,
  'transfer.arrivedMore': (p, f) =>
    `${f.amount(p.received)} ulaştı, çıkandan ${f.amount(p.more)} fazla: bu kısım transferin parçası değildir.`,
  'transfer.rule': () => 'Coinleri kendi cüzdanlarınız arasında taşımak satış değildir; alış tarihleri ve maliyet korunur.',
  'transfer.ownAddresses': (p, f) =>
    `${f.amount(p.amount)}, “${p.wallet}” cüzdanının bir adresinden diğerine gitti: coinler alış tarihleri ve fiyatlarıyla cüzdanda kalır; yalnızca ağ ücreti çıkar.`,
  'transfer.bridge': (p, f) =>
    `${f.amount(p.amount)}, “${p.wallet}” cüzdanının içinde ${p.from} ağından ${p.to} ağına geçti (köprü, bridge): başka bir ağda aynı coin. Coinler alış tarihleri ve fiyatlarıyla cüzdanda kalır; yalnızca ücretler çıkar.`,
  'transfer.network': (p) => `Coinler ${p.from} ağından ${p.to} ağına geçti (köprü, bridge): başka bir ağda aynı coin, 1:1 taşındı.`,
  'transfer.sameHash': (p) => `İki kayıt da aynı blokzincir işlemini gösteriyor (${p.hash}): saatleri ne olursa olsun, tek bir transferin iki ucudur.`,
  'transfer.splitOut': (p, f) =>
    `${f.amount(p.total)}, “${p.wallet}” cüzdanından çıktı ve ${p.count} parça hâlinde ulaştı; bunun ${f.amount(p.part)} kadarı “${p.to}” cüzdanına geldi. Her giriş kendi payıyla bağlıdır; biri, toplamdan paylar çıkınca kalanı da (örneğin ağ ücreti) taşır.`,
  'transfer.splitIn': (p, f) =>
    `Kendi ${p.count} çıkışınız “${p.wallet}” cüzdanına ${f.amount(p.total)} tutarında tek bir giriş olarak ulaştı; bunun ${f.amount(p.part)} kadarı “${p.from}” cüzdanından geldi. Her çıkış kendi payıyla bağlıdır; biri, toplamdan paylar çıkınca kalanı da (örneğin ağ ücreti) taşır.`,
  'transfer.shortfall': (p, f) => `Bu transferdeki ${f.amount(p.amount)} “${p.wallet}” cüzdanında bulunamadı: daha eski kayıtların bir kısmı eksik.`,
  'transfer.heldLess': (p, f) => `“${p.wallet}” cüzdanında çıkandan ${f.amount(p.amount)} az vardı: iki kayıt tutarı farklı yuvarlıyor.`,
  'transfer.rounding': (p, f) =>
    `${f.amount(p.sent)} çıktı, ${f.amount(p.received)} geldi: ${f.amount(p.excess)} fazla. Fark sekizinci ondalık basamaktan küçük, çünkü iki kayıt tutarı farklı yuvarlıyor. Fazla birimler, taşınan coinlere onların alış tarihiyle ve maliyetsiz olarak eklenir.`,
  'neutral.feeNeutral': (p, f) => `“${p.wallet}” cüzdanından çıkan ücret (${f.amount(p.amount)}) satış sayılmadı (ayar).`,
  'neutral.giftOut': (p, f) => `“${p.wallet}” cüzdanından ${f.amount(p.amount)} hediye edildi. Hediye satış değildir.`,
  'neutral.redeemed': (p, f) =>
    `“${p.wallet}” cüzdanından ${f.amount(p.amount)}, tokenın çıkarılma amacı olan ürün veya hizmet karşılığında geri verildi. Bu bir satış değildir; bu yüzden ne kazanç ne de zarar doğar.`,
  'neutral.redeemedBasis': () =>
    'Dayanak, bu işlem için seçilen türdür: tokenı çıkaran taraf, token karşılığında tam olarak bu ürünü veya hizmeti vaat etmiştir. Token ödeme aracı olarak harcanırsa veya başka bir coinle takas edilirse bu bir satıştır.',
  'neutral.lost': (p, f) => `“${p.wallet}” cüzdanından ${f.amount(p.amount)} kaybedildi. Satış değildir, bu yüzden indirilebilir bir zarar doğmaz (yaygın görüş).`,
  'issue.lostCoins': (p, f) =>
    `${f.date(p.date)} tarihinde “${p.wallet}” cüzdanından ${f.amount(p.amount)} kaybedildi; bunun ${f.amount(p.inPeriod)} kadarı bir yıl veya daha kısa süre elde tutulmuştu ve maliyeti ${f.eur(p.costEur)} idi.`,
  'issue.lostAssumed': () =>
    'Zarar düşülmedi: coin kaybetmek (kaybolan anahtarlar, bir hack, bir dolandırıcılık, iflas eden bir platform) satış değildir. Yaygın görüş budur; vergi idaresi de 2022 yılında böyle yanıt verdi. Başka bir görüş, bir yıl veya daha kısa süre elde tutulan coinlerin maliyetini zarar olarak düşer.',
  'advice.businessPay': () =>
    'İşletmede kalan coinler burada değil, işletmenin hesabında yer alır: o cüzdanı bu profile almayın. Coinler maaş veya özel bir ödemeyse türünü değiştirin.',
  'advice.lostCoins': () =>
    'Kaybolduysa bunu onaylayın. Satıldıysa veya takas edildiyse türünü değiştirin. Zarar ancak başka birine satışla, küçük bir bedelle de olsa, gerçekleştiğinde kesin olarak sayılır. Diğer görüş kaybolan coinleri zarar olarak düşer: bu, hepsi için geçerli bir ayardır ve rapor bunu belirtir.',
  'issue.prediction': (p, f) => `${p.year} yılında tahmin piyasası pozisyonlarından ${p.count} sonuç: toplam ${f.eur(p.result)} (ödenen veya kaybedilenin piyasa değeri).`,
  'issue.predictionView': (p) =>
    ({
      'private-sale':
        'Özel satış sayıldı (§ 23): paylar tokendır ve bir pozisyonu kapatmak onları satar. Vergi idaresi tahmin piyasaları hakkında hiçbir şey söylemedi; başkaları bunu vadeli işlem (sermaye geliri) veya bahis (gelir değil) olarak görür.',
      derivative:
        'Vadeli işlem sayıldı (sermaye geliri, § 20): bir pay, belirli bir olay gerçekleşirse ödeme yapar. Vergi idaresi tahmin piyasaları hakkında hiçbir şey söylemedi; başkaları bunu özel satış (§ 23) veya bahis (gelir değil) olarak görür.',
      bet: 'Bahis sayıldı: hiçbir türden gelir değildir, zararlar indirilmez. Vergi idaresi tahmin piyasaları hakkında hiçbir şey söylemedi; başkaları bunu özel satış (§ 23) veya vadeli işlem (sermaye geliri) olarak görür.',
    })[p.view],
  'advice.prediction': (p) => `Hangi görüşün geçerli olduğu, tüm tahmin piyasaları için ortak bir ayardır${p.view === 'private-sale' ? '' : ' (varsayılan: özel satış)'}; rapor bunu belirtir.`,
  'impact.prediction': (p, f) => `Başka bir görüşe göre bu sonuç (${f.eur(p.result)}) ${p.year} yılında başka bir yerde sayılır veya hiç sayılmazdı.`,
  'impact.lostCoins': (p, f) => `Diğer görüşe göre ${p.year} yılında ${f.eur(p.loss)} zarar sayılırdı.`,
  'neutral.unmatchedWithdrawal': (p, f) => `${f.amount(p.amount)}, “${p.wallet}” cüzdanından içe aktarılmamış bir hedefe çıktı. Varsayım: hâlâ sizin → satış değil.`,
  'neutral.nonTaxableOut': (p, f) => `“${p.wallet}” cüzdanından çekilen tutar: ${f.amount(p.amount)}. Vergiye tabi değildir.`,
  'neutral.airdrop': (p, f) =>
    `“${p.wallet}” cüzdanına airdrop olarak ${f.amount(p.amount)} geldi. Gelir değildir (karşılığında hizmet verilmediği varsayılır); maliyeti 0 €, ` +
    (p.taxFreeFrom ? `${f.date(p.taxFreeFrom)} tarihinden itibaren satışı vergisiz.` : 'planlanan reforma göre yeni varlık: satışı hiçbir zaman vergisiz olmaz.'),
  'neutral.freeReceipt': (p, f) =>
    `“${p.wallet}” cüzdanına bir hizmet karşılığında veya karşılıksız olarak ${f.amount(p.amount)} geldi. Planlanan reforma göre (tasarı) bu gelir değildir: coinler 0 € karşılığında edinilmiş sayılır ve satıldıklarında tüm değer vergilenir.`,
  'neutral.giftIn': (p, f) =>
    `“${p.wallet}” cüzdanına hediye olarak ${f.amount(p.amount)} geldi. Gelir değildir; hediye edenin alış tarihi ve maliyeti geçerli olurdu, ama bilinmediği için 0 € ve geldiği gün kullanıldı.`,
  'neutral.giftOfMoney': (p, f) =>
    `“${p.wallet}” cüzdanına hediye olarak ${f.amount(p.amount)} geldi. Gelir değildir; hediye edenin alış tarihi ve maliyeti geçerli olurdu, ama bilinmediği için geldiği günün değeri kullanıldı (${f.eur(p.value)}).`,
  'neutral.giftInFromGiver': (p, f) => `“${p.wallet}” cüzdanına hediye olarak ${f.amount(p.amount)} geldi. Gelir değildir: hediye edenin sizin girdiğiniz alış bilgileri aynen devam eder.`,
  'neutral.giftPart': (p, f) =>
    `Hediye eden ${f.date(p.date)} tarihinde ${f.amount(p.amount)} aldı, ödediği tutar ${f.eur(p.cost)}` + (p.taxFreeFrom ? `; ${f.date(p.taxFreeFrom)} tarihinden itibaren vergisiz.` : '.'),
  'neutral.unmatchedDeposit': (p, f) =>
    `“${p.wallet}” cüzdanına içe aktarılmamış bir kaynaktan ${f.amount(p.amount)} geldi. Varsayım: o gün piyasa değerinden (${f.eur(p.value)}) satın alındı.`,
  'neutral.wageReceived': (p, f) => `“${p.wallet}” cüzdanına maaş olarak ${f.amount(p.amount)} geldi (${f.eur(p.value)}).`,
  'neutral.businessPayReceived': (p, f) => `“${p.wallet}” cüzdanına, bir işletmenin veya serbest çalışmanın faturası karşılığında ${f.amount(p.amount)} geldi (${f.eur(p.value)}).`,
  'neutral.wageElsewhere': () =>
    "Coin olarak ödenen maaş, alındığı andaki piyasa değeriyle ücret geliridir (§ 19 EStG): bu raporda değil, diğer ücretlerinizle birlikte Anlage N’de beyan edilir (Almanya’daki bir işveren bunu maaş bordrosunda bildirir). Coinler bu değerden alınmış sayılır; elde tutma süreleri alındıkları gün başlar.",
  'neutral.businessPayElsewhere': () =>
    'Bir işletmenin veya serbest çalışanın işi karşılığında aldığı ödeme, coinlerin alındığı andaki değeriyle işletme geliridir (§ 15 / § 18 EStG): bu rapora değil, işletmenin hesaplarına (EÜR, Anlage S veya G) aittir.',
  'neutral.businessPayWithdrawn': () =>
    'Varsayım: coinler alındıkları anda işletmeden özel mal varlığına çekildi. Böyle bir çekiş aynı değerden alım sayılır (§ 23 Abs. 1 Satz 2 EStG); elde tutma süresi o zaman başlar. İşletmede kalan coinler özel mal varlığı değildir: satışları, elde tutma süresi olmayan işletme geliridir ve bu hesaplama onları kapsamaz.',
  'neutral.nonTaxableIn': (p, f) => `“${p.wallet}” cüzdanına ${f.amount(p.amount)} yatırıldı (${f.eur(p.value)}): vergiye tabi değildir; bu değerden edinilmiş sayılır.`,
  'neutral.hardFork': (p, f) =>
    `“${p.wallet}” cüzdanına ${f.date(p.at)} tarihli ${p.parent} hard forkundan ${f.amount(p.amount)} geldi. Gelir değildir. Yeni coinler, fork anında orada duran ${p.lots} ${p.parent} lotunun alış tarihlerini ve maliyetinin bir kısmını devralır.`,
  'neutral.hardForkLater': (p, f) =>
    `Coinler ${f.date(p.credited)} tarihinde hesaba geçti. Belirleyici olan, ${f.date(p.at)} tarihindeki fork anında eldeki ${p.parent} miktarıdır; sonradan alınan veya satılan değil.`,
  'neutral.hardForkCost': (p, f) =>
    `Maliyet, fork anındaki piyasa fiyatlarının oranına göre bölündü: ${f.amount(p.coins)} değeri ${f.eur(p.value)}, ${f.amount(p.original)} değeri ${f.eur(p.originalValue)} idi → maliyetin (${f.eur(p.cost)}) ${shareOf(p.share, f)} kadarı, yani ${f.eur(p.moved)} yeni coinlere geçer. Bundan sonra ${p.original.asset} maliyeti o kadar daha düşüktür.`,
  'neutral.hardForkNoPrice': (p, f) =>
    `Fork anında ${p.coin} için fiyat yok: yeni coinler o anda değersiz sayılır ve tüm maliyet (${f.eur(p.cost)}) ${p.parent} üzerinde kalır.`,
  'neutral.hardForkPart': (p, f) => `Bu kayıt, forktan gelen toplam ${f.amount(p.total)} içinden ${f.amount(p.amount)}: maliyetin ${f.eur(p.cost)} kadarı buna aittir.`,
  'neutral.hardForkUnknown': (p, f) =>
    `“${p.wallet}” cüzdanına bir hard forktan ${f.amount(p.amount)} geldi, ama fork anında orada asıl coin yoktu. Varsayım: geldiği gün 0 € karşılığında edinildi.`,
  'neutral.migration': (p, f) =>
    `“${p.wallet}” cüzdanında token geçişi: ${f.amount(p.from)} → ${f.amount(p.to)}. Satış değildir; ${p.lots} lot alış tarihini ve maliyetini korur.`,

  /* income ---------------------------------------------------------------- */
  'income.received': (p, f) => `${CATEGORY[p.category]}: ${f.date(p.date)} tarihinde “${p.wallet}” cüzdanına ${f.amount(p.amount)} geldi.`,
  'income.accruedPart': (p, f) => `${f.date(p.from)} ile ${f.date(p.to)} arasında kazanılan bir ödülün payı: “${p.wallet}” cüzdanında ${f.amount(p.amount)}.`,
  'income.accrualCut': (p, f) =>
    `${f.date(p.since)} tarihinden beri biriken ${f.amount(p.total)}, ${f.date(p.claimed)} tarihinde talep edildi. Henüz talep edilmemiş bir ödül, en geç ${p.parts > 1 ? `yıl sonunda alınmış sayılır: her 31 Aralık’ta bölünerek ${p.parts} paya ayrıldı` : 'kazanıldığı yılın sonunda alınmış sayılır'}.`,
  'income.accruedEvenly': () => 'Varsayım: ödül zaman içinde eşit biçimde birikti; her pay kendi sonundaki değerle hesaplandı (31 Aralık veya talep anı).',
  'income.accruedWithStake': (p, f) =>
    `Varsayım: ödül, geçen süreye ve her an stake edilen miktara göre birikti; bunun ${shareOf(p.share, f)} kadarı ${f.date(p.from)} ile ${f.date(p.to)} arasına düşer. Her pay kendi sonundaki değerle hesaplandı (31 Aralık veya talep anı).`,
  'income.enteredPart': (p, f) =>
    `Girilen ${f.eur(p.entered)} değeri ödülün tamamı içindir; bunun ${f.eur(p.value)} kadarı ${f.amount(p.amount)} olan bu paya düşer: ${p.by === 'market' ? 'payların piyasa değerine' : 'her payın piyasa değeri bilinmediği için miktara'} göre bölündü.`,
  'income.rule': (p, f) => `Alındığı andaki değeriyle diğer gelir sayılır (§ 22 Nr. 3 EStG): ${f.eur(p.value)}.`,
  'income.ruleCapital': (p, f) =>
    `2027 yılından itibaren alındı: planlanan reforma göre (tasarı) staking ve borç verme ödülleri, alındıkları andaki değerleriyle sermaye geliridir (§ 20 Abs. 1 Nr. 12 EStG-E): ${f.eur(p.value)}.`,
  'tokenSale.paid': (p, f) =>
    `Bir token satışının ödemesi olarak siz bağladınız: “${p.wallet}” cüzdanından ${f.amount(p.amount)} ödendi, karşılığında ${f.amount(p.bought)} sonradan teslim edildi. Şimdiye kadar ${p.deliveries} teslimat${p.open ? `, ${f.amount(p.open)} daha gelecek` : ''}.`,
  'tokenSale.totalBelow': (p, f) => `Alınan miktar olarak ${f.amount(p.bought)} girildi, ama ${f.amount(p.delivered)} geldi: gelen miktar alınmış sayılır.`,
  'tokenSale.delivered': (p, f) =>
    `Ödemesi ${f.date(p.paidDate)} tarihinde ${f.amount(p.paid)} ile yapılan token satışının teslimatı olarak siz bağladınız (${p.of} teslimattan ${p.part}. teslimat): “${p.wallet}” cüzdanına ${f.amount(p.amount)} geldi${p.open ? ` (${f.amount(p.open)} daha gelecek)` : ''}.`,
  'tokenSale.cost': (p, f) =>
    `Maliyeti, ödenen bedelden kendi payıdır: ${new Decimal(p.fee).isZero() ? f.eur(p.paid) : `(${f.eur(p.paid)} + ödemenin ücreti ${f.eur(p.fee)})`} × ${f.amount(p.amount)} ÷ ${f.amount(p.bought)} = ${f.eur(p.cost)}.`,
  'tokenSale.fromDelivery': (p, f) =>
    `Elde tutma süresi, coinlerin geldiği anda, yani cüzdanın veya platformun gösterdiği zamanda başlar (${f.date(p.date)})${p.taxFreeFrom ? `: ${f.date(p.taxFreeFrom)} tarihinden itibaren satışları vergisizdir` : ''}.`,
  'tokenSale.fromContract': (p, f) =>
    `Alımın hangi gün kararlaştırıldığını gösteren belgeler olduğunu belirttiniz: elde tutma süresi ${f.date(p.date)} tarihli ödemeyle başlar${p.taxFreeFrom ? `, ${f.date(p.taxFreeFrom)} tarihinden itibaren satışları vergisizdir` : ''}. Bu belgeleri Finanzamt için saklayın.`,
  'receipt.feeWithheld': (p, f) =>
    `Platform ${f.amount(p.credited)} tahakkuk ettirdi ve bunun ${f.amount(p.fee)} kadarını kendi komisyonu olarak kesti: ${p.arrived ? `cüzdana ${f.amount(p.arrived)} geldi, yalnızca bu tutar hesaba katılır.` : 'cüzdana hiçbir şey gelmedi.'}`,
  'receipt.feeInCost': (p, f) =>
    `Coinleri almak için ödenen ağ ücreti (${f.amount(p.fee)}, ${f.eur(p.feeEur)}) maliyetlerinin parçasıdır; bu yüzden satıldıklarında hesaba katılır.`,
  'income.maybeBusiness': () =>
    'Özel gelir sayıldı. Madencilik veya kendi node’unuz (düğüm) bir işletme olarak yürütülüyorsa bu, işletme geliridir (Anlage G) ve bu coinler hiçbir zaman vergisiz olmaz.',
  'income.newLot': (p, f) =>
    `Coinler, geldikleri gün ${f.eur(p.value)} karşılığında alınmış sayılır; ` +
    (p.taxFreeFrom ? `${f.date(p.taxFreeFrom)} tarihinden itibaren satışları vergisizdir.` : 'yeni varlık olarak (planlanan reform) hiçbir zaman vergisiz olmazlar.'),

  /* derivatives (capital income) ---------------------------------------------- */
  'prediction.profit': (p, f) => `Bir tahmin piyasası pozisyonunun kârı: ${f.date(p.date)} tarihinde “${p.wallet}” cüzdanına ${f.amount(p.amount)} ödendi${inFile(p.rawLabel)}.`,
  'prediction.loss': (p, f) => `Bir tahmin piyasası pozisyonunun zararı: ${f.date(p.date)} tarihinde “${p.wallet}” cüzdanında ${f.amount(p.amount)} kaybedildi${inFile(p.rawLabel)}.`,
  'prediction.paidOut': (p, f) =>
    `Ödenen ${f.amount(p.amount)}, o gün ${f.eur(p.value)} (piyasa değeri) karşılığında alınmış sayılır; ` +
    (p.taxFreeFrom ? `${f.date(p.taxFreeFrom)} tarihinden itibaren satışı vergisizdir.` : 'yeni varlık olarak (planlanan reform) hiçbir zaman vergisiz olmaz.'),
  'prediction.stake': (p, f) => `Bir tahmin piyasası pozisyonuna yatırılan tutar: bunun için ${f.amount(p.amount)} verildi, piyasa değerinden.`,
  'prediction.stakeGiven': (p, f) =>
    `Kaybedilen ${f.amount(p.amount)}, pozisyonun bedeli olarak “${p.wallet}” cüzdanından çıktı: pozisyon için coin vermek, onları piyasa değerinden elden çıkarmaktır; ayrı takas kaydına bakın.`,
  'prediction.asSale': () =>
    'Özel satış sayıldı (ayar): bir pozisyonun payları, diğer kripto varlıklar gibi tokendır; pozisyonu kapatmak, yani payları satmak veya olay sonuçlanınca bozdurmak onları satar (§ 23 EStG). Dışa aktarım yalnızca sonucu gösterir: kazanç veya zarar odur. Tartışmalıdır: vergi idaresi tahmin piyasaları hakkında hiçbir şey söylemedi.',
  'prediction.asDerivative': () =>
    'Vadeli işlem sayıldı (ayar): bir pay, ikili opsiyon gibi, belirli bir olay gerçekleşirse ödeme yapar (§ 20 Abs. 2 Satz 1 Nr. 3 EStG); bu yüzden sonuç sermaye geliridir. Tartışmalıdır: vergi idaresi tahmin piyasaları hakkında hiçbir şey söylemedi.',
  'prediction.asBet': () =>
    'Bahis sayıldı (ayar): bir bahsi kazanmak veya kaybetmek, Alman gelir vergisinde hiçbir türden gelir değildir (§ 2 EStG; Spiel und Wette, § 762 BGB); bu yüzden sonuç hiçbir yerde sayılmaz ve zarar indirilmez. Tartışmalıdır: vergi idaresi tahmin piyasaları hakkında hiçbir şey söylemedi.',
  'holding.position': () =>
    'Pozisyonun ne zaman açıldığı dışa aktarımda yazmıyor: önceki bir yıl içinde açılmış sayılır (olaylara dayalı pozisyonlar nadiren daha uzun sürer), bu yüzden sonuç vergiye tabidir.',
  'derivative.profit': (p, f) => `${f.date(p.date)} tarihinde “${p.wallet}” cüzdanına türev işlem kârı olarak ${f.amount(p.amount)} ödendi${inFile(p.rawLabel)}.`,
  'derivative.loss': (p, f) => `${f.date(p.date)} tarihinde “${p.wallet}” cüzdanındaki teminattan türev işlem zararı olarak ${f.amount(p.amount)} kesildi${inFile(p.rawLabel)}.`,
  'derivative.fee': (p, f) => `${f.date(p.date)} tarihinde “${p.wallet}” cüzdanından bir türev pozisyonu için ${f.amount(p.amount)} ücret kesildi${inFile(p.rawLabel)}.`,
  'derivative.feePaid': (p, f) => `Bununla birlikte kesilen işlem ücreti: ${f.amount(p.fee)} = ${f.eur(p.feeEur)}.`,
  'derivative.rule': () =>
    'Nakit olarak kapatılan futures, süresiz sözleşmeler (perpetual), opsiyonlar, CFD’ler ve marjin pozisyonları vadeli işlemdir (Termingeschäfte): gerçekleşen sonuçları özel satış değil, sermaye geliridir (§ 20 EStG).',
  'derivative.costs': (p, f) => `Pozisyonla doğrudan ilgili ücretler (${f.eur(p.fees)}) sonucu azaltır.`,
  'derivative.result': (p, f) => `Sermaye geliri: sonuç ${f.eur(p.result)} − ücretler ${f.eur(p.fees)} = ${f.eur(p.net)}.`,
  'derivative.newLot': (p, f) =>
    `Alınan ${f.amount(p.amount)}, o gün ${f.eur(p.value)} (piyasa değeri) karşılığında alınmış sayılır; ` +
    (p.taxFreeFrom ? `${f.date(p.taxFreeFrom)} tarihinden itibaren satışı vergisizdir.` : 'yeni varlık olarak (planlanan reform) hiçbir zaman vergisiz olmaz.'),
  'derivative.settledDisposal': (p, f) =>
    `${f.amount(p.amount)}, “${p.wallet}” cüzdanındaki teminattan ödendi: coin vermek, onları piyasa değerinden elden çıkarmak sayılır (ayar); ayrı elden çıkarma kaydına bakın.`,
  'derivative.settledNeutral': (p, f) => `${f.amount(p.amount)}, “${p.wallet}” cüzdanındaki teminattan çıktı, ama satış sayılmadı (ayar).`,
  'derivative.settlementValue': (p, f) => `Verilen ${f.amount(p.amount)} için piyasa değeri: ${f.eur(p.value)} (türev işlemin sonucuyla aynı fiyat).`,
  'neutral.derivativeSettlement': (p, f) =>
    `Bir türev işlem zararını veya ücretini karşılamak için “${p.wallet}” cüzdanındaki teminattan ${f.amount(p.amount)} çıktı; satış sayılmadı (ayar).`,

  /* margin, loans, short sales -------------------------------------------- */
  'margin.rule': () =>
    'Gerçek coinlerle yapılan marjinli işlem, diğerleri gibi bir alım veya satımdır (§ 23 EStG). Tartışmalıdır: vergi idaresi bunu türev işlem olarak görebilir (§ 20 EStG).',
  'margin.fee': (p, f) => `“${p.wallet}” cüzdanından marjin pozisyonları için faiz veya ücret kesildi: ${f.amount(p.amount)} (${f.eur(p.value)}).`,
  'margin.costs': (p, f) => `Bu pozisyona ait ${p.count} marjin ücreti var, toplam ${f.eur(p.total)}.`,
  'margin.feeOfSale': (p, f) => `Dosya bunun hangi pozisyona ait olduğunu söylemiyor. ${f.date(p.date)} tarihli marjinli ${p.asset} satışının gideri sayıldı.`,
  'margin.feeWaiting': () => 'Verilerin sonunda pozisyon hâlâ açık: ücret, pozisyon satıldığında gider olur. O zamana kadar hiçbir şeyi azaltmaz.',
  'short.sold': (p, f) =>
    `Satılan birimlerin ${f.amount(p.amount)} kadarı ödünç alınmıştı${p.lender === 'exchange' ? ` (“${p.wallet}” cüzdanında yoktu, borsa ödünç verdi)` : ''}: alınmadan önce satıldı (açığa satış). Maliyetleri, sonradan yerlerine konan birimlerin fiyatıdır; o zamana kadar bu kısmın sonucu açıktır ve 0 € sayılır.`,
  'short.cover': (p, f) =>
    `${f.eur(p.cost)} karşılığında alınan bu ${f.amount(p.amount)}, ${f.date(p.sold)} tarihinde açığa satılan pozisyonu${p.sales > 1 ? ` (ve ${p.sales - 1} pozisyonu daha)` : ''} kapatır: fiyatları o satışın alış maliyetidir, varlık olarak elde kalmazlar.`,
  'short.covered': (p, f) =>
    `Ödünç birimlerin ${f.amount(p.amount)} kadarının yerine, ${f.date(p.acquired)} tarihinde “${p.wallet}” cüzdanında ${f.eur(p.cost)} karşılığında alınan birimler kondu: bu kısmın alış maliyeti budur.`,
  'short.coveredByOwn': (p, f) =>
    `Ödünç birimlerin ${f.amount(p.amount)} kadarının yerine, satıştan önce zaten sizin olan birimler kondu (“${p.wallet}” cüzdanında ${f.date(p.acquired)} tarihinde ${f.eur(p.cost)} karşılığında alınmış). Satış anında böyle coinleriniz olduğu için bu birimlerin olağan elde tutma süresi geçerlidir.`,
  'holding.short': (p, f) =>
    `Satış ${f.date(p.sold)}, alış ${p.days === 0 ? 'aynı gün' : `${f.date(p.acquired)} (${p.days} gün sonra)`}: alınmadan önce satıldı. Bu her zaman özel satıştır, elde tutma süresi yoktur → vergiye tabi.`,
  'holding.shortOpen': (p, f) => `Ödünç alınan birimler ${f.date(p.sold)} tarihinde satıldı ve yerlerine henüz yenisi konmadı: sonuç açık, şimdilik 0 € sayılır.`,
  'holding.borrowed': (p, f) =>
    `${f.date(p.received)} tarihinde ödünç alındı, hiç satın alınmadı: satışı, elde tutma süresi olmayan bir açığa satıştır → vergiye tabi. Sonucu, yerine konacak birimlerin kaça mal olacağına bağlıdır.`,
  'loan.received': (p, f) => `${f.amount(p.amount)} ödünç alındı, “${p.wallet}” cüzdanına geldi.`,
  'loan.receivedRule': () => 'Ödünç alınan varlıklar geri verilecektir: bunları almak ne gelir ne de alımdır.',
  'loan.repaid': (p, f) =>
    `Bir kredi için “${p.wallet}” cüzdanından ${f.amount(p.amount)} geri ödendi; ${new Decimal(p.owed.amount).isZero() ? 'artık borç kalmadı' : `kalan borç: ${f.amount(p.owed)}`}.`,
  'loan.repaidRule': () => 'Ödünç alınan varlıkları aynı türden geri vermek satış değildir.',
  'loan.returnedBorrowed': (p, f) => `Bunun ${f.amount(p.amount)} kadarı, ödünç alınan birimlerin kendisidir.`,
  'loan.replaced': (p, f) =>
    `${f.amount(p.amount)}, ${f.date(p.sold)} tarihinde satılan ödünç birimlerin yerine konur; fiyatları (${f.eur(p.cost)}) o satışın alış maliyetidir.`,
  'loan.exchanged': (p, f) =>
    `${f.amount(p.amount)} kendi birimlerinizdi (alış ${f.date(p.acquired)}), ödünç alınanlar ise hâlâ “${p.wallet}” cüzdanında: artık onlar sizin, bu alış tarihi ve maliyetle.`,
  'loan.interest': (p, f) =>
    `Borcun üzerinde ${f.amount(p.amount)} ödendi: faiz. Bunu coinlerle ödemek, onları piyasa değerinden elden çıkarmaktır; faizin kendisi otomatik olarak indirilmez.`,
  'loan.unknown': (p, f) => `Verilerinizde bu varlığa ait bir kredi yok. Varsayım: ${f.amount(p.amount)} bir ödeme gibi sayılır, yani piyasa değerinden elden çıkarılmıştır.`,

  /* receipt tokens, pools, protocols --------------------------------------- */
  'receipt.entered': (p, f) =>
    `“${p.wallet}” cüzdanından ${f.amount(p.given)} yatırıldı, karşılığında ${f.amount(p.received)} alındı. ${p.lots} lot, alış tarihini ve maliyetini tokenda korur.`,
  'receipt.returned': (p, f) =>
    `${f.amount(p.given)} geri verildi, “${p.wallet}” cüzdanına ${p.received.map((a) => f.amount(a)).join(' ve ')} geldi. Coinler, yatırılmadan önceki tarihlerini ve maliyetlerini taşır.`,
  'receipt.returnedUnknown': (p, f) =>
    `${f.amount(p.given)} geri verildi, “${p.wallet}” cüzdanına ${f.amount(p.received)} geldi. Bu token için vaktiyle ne yatırıldığı verilerinizde yok; tokenın tarihi ve maliyeti coinlerde devam eder.`,
  'receipt.rule': () => 'Token yalnızca yatırılan coinleri temsil eder, coinler sizin kalır: ne satış ne alımdır.',
  'receipt.poolRule': () => 'Coinleri bir likidite havuzuna koymak ve geri almak nötr sayılır (ayar); yalnızca havuzun takas ettiği veya kazandırdığı hesaba katılır.',
  'receipt.surplus': (p, f) => `${p.token} karşılığında, yatırılandan ${f.amount(p.amount)} fazla geri geldi: coinleri orada bırakmanın getirisi.`,
  'receipt.lost': (p, f) => `Yatırılandan ${f.amount(p.amount)} eksik geri geldi. Bunlar satılmadan yok oldu, bu yüzden maliyetleri indirilemez.`,
  'pool.exchanged': (p, f) =>
    `${p.assumed ? 'Varsayım: bu bir likidite havuzuydu. ' : ''}Konulandan ${p.missing.map((a) => f.amount(a)).join(' ve ')} eksik, ${p.surplus.map((a) => f.amount(a)).join(' ve ')} fazla geri geldi: havuz birini diğeriyle takas etti. Satış bedeli, fazladan gelenin piyasa değeridir; havuz ücretleri bunun içindedir ve ayrılamaz.`,
  'protocol.deposit': (p, f) => `“${p.wallet}” cüzdanından ${f.amount(p.amount)} bir protokole gitti; alış tarihleri ve maliyetiyle “${p.place}” adı altında tutulur.`,
  'protocol.withdrawal': (p, f) => `“${p.place}” kaydından “${p.wallet}” cüzdanına ${f.amount(p.amount)}, alış tarihleri ve maliyetiyle geri geldi.`,
  'protocol.rule': () => 'Bir protokolde kilitli coinler sizin kalır: ne satış ne alımdır.',
  'protocol.surplus': (p, f) => `“${p.place}” kaydından, konulandan ${f.amount(p.amount)} fazla geri geldi: coinleri orada bırakmanın getirisi.`,
  'protocol.named': (p) =>
    `Protokolü siz belirttiniz: “${p.protocol}”.`,
  'protocol.otherPlace': (p) =>
    `${p.named ? `Veriler bu geri dönüş için “${p.named}” adını veriyor, ama oraya bir yatırma göstermiyor` : 'Veriler bu geri dönüşün protokolünü belirtmiyor'}. Varsayım: coinler, hâlâ coin bulunan “${p.place}” kaydından geldi.`,
  'protocol.gone': (p, f) =>
    `Yatırılanın ${f.amount(p.amount)} kadarı “${p.place}” kaydından geri gelmedi.`,
  'protocol.tookPledged': (p, f) =>
    `Bunların ${f.amount(p.amount)} kadarı “${p.place}” kaydında teminat olarak duruyordu. Varsayım: likidasyon önce teminattaki coinleri, kendi alış tarihleriyle alır.`,
  'protocol.tookFrom': (p, f) =>
    `Bunların ${f.amount(p.amount)} kadarı cüzdanda yoktu, ama “${p.place}” kaydında vardı. Varsayım: oradan geldiler (örneğin likide edilen teminat).`,

  /* NFTs ------------------------------------------------------------------- */
  'trade.linkedAcrossDays': (p, f) =>
    `${f.date(p.given)} tarihinde “${p.outWallet}” cüzdanından ${f.amount(p.out)} çıktı, ${f.date(p.received)} tarihinde “${p.inWallet}” cüzdanına ${f.amount(p.inn)} geldi. ` +
    `Takas, verilen coinler çıktığı anda yapılmış sayılır (karşılığı o andan itibaren borçtur); ikisi de o günkü değerle hesaplanır.`,
  'trade.noRate': (p) => `${p.money} için bu günün kuru yok: işlem, coinin piyasa fiyatıyla hesaplanır.`,
  'trade.nft': (p) => `${p.asset} için piyasa fiyatı yok; değeri, karşılığında verilenin veya alınanın değeridir.`,
  'disposal.nft': (p) => `${p.asset} eşsizdir: ilk giren ilk çıkar sırası değil, kendi alış fiyatı ve tarihi geçerlidir.`,

  /* issues ---------------------------------------------------------------- */
  'issue.openShortSale': (p, f) =>
    `${f.date(p.date)} tarihinde “${p.wallet}” cüzdanında ödünç alınan coinler satıldı: ${f.eur(p.proceeds)} karşılığında ${f.amount(p.amount)}. Verilerinizin sonuna kadar yerine konmadı. Satışın sonucu açık (şimdilik 0 €); kredi geri ödendiğinde satışın yapıldığı yıla ait olur.`,
  'issue.openMarginShort': (p, f) =>
    `${f.date(p.date)} tarihinde “${p.wallet}” cüzdanında marjinle ${f.amount(p.amount)}, ${f.eur(p.proceeds)} karşılığında açığa satıldı ve verilerinizin sonuna kadar geri alınmadı. Sonuç açık (şimdilik 0 €).`,
  'issue.unknownLoan': (p, f) =>
    `${f.date(p.date)} tarihinde “${p.wallet}” cüzdanından, verilerinizde olmayan bir kredi için ${f.amount(p.amount)} geri ödediniz. Kredi eklenene kadar bu, coinle ödeme sayılır.`,
  'issue.incompleteDerivative': (p, f) => `“${p.wallet}” cüzdanındaki ${f.date(p.date)} tarihli “${p.rawLabel}” türev satırında sonuç tutarı yok; hesaba katılmadı.`,
  'issue.missingHistory': (p, f) =>
    p.fee
      ? `${f.date(p.date)} tarihinde “${p.wallet}” cüzdanından, içinde bulunmayan coinlerle ${f.amount(p.amount)} ücret ödendi. Muhtemelen alımlar veya gelen transferler eksik ya da ücret, dosyada çıkan miktarın içinde zaten yer alıyor.`
      : `${f.date(p.date)} tarihinde “${p.wallet}” cüzdanından, o güne kadar gelenden ${f.amount(p.amount)} fazla satıldı. Muhtemelen alımlar veya gelen transferler eksik.`,
  'issue.outflowShortfall': (p, f) => `${f.date(p.date)} tarihinde “${p.wallet}” cüzdanından ${f.amount(p.amount)} çıktı, oysa verilerinize göre cüzdanda bu kadar yoktu.`,
  'issue.arrivedLater': (p, f) =>
    `“${p.wallet}” cüzdanına ${after(p.seconds)} sonra ${f.amount(p.amount)} geldi. İki kaydın saatleri farklıysa (başka saat dilimi, başka saat) bu coinler daha önce oradaydı ve hiçbir şey eksik değil.`,
  'issue.missingPrice': (p, f) =>
    isFiat(p.amount.asset)
      ? `${f.date(p.date)} tarihindeki ${f.amount(p.amount)} için döviz kuru yok. Bu parayla alınıp satılan coinler kendi piyasa fiyatıyla hesaplanır.`
      : `${f.date(p.date)} tarihindeki ${f.amount(p.amount)} için fiyat yok. Değeri 0 € olarak alındı.`,
  'issue.uncertainPrice': (p, f) =>
    `${f.date(p.date)} tarihindeki ${f.amount(p.amount)} için iki borsanın fiyatı birbirini tutmuyor: ${p.provider} kaynağında ${p.pair} ${f.price(p.unitPrice)} (değer ${f.eur(p.eur)}), ` +
    `${p.checkProvider} kaynağında ${p.checkPair} ${f.price(p.checkUnitPrice)} (değer ${f.eur(p.checkEur)}); fark ${percent(p.deviation, f)}. ` +
    (p.quietSince
      ? `${p.provider} borsasında ${p.pair}, ${priceMoment(p.quietSince)} tarihinden beri hiç işlem görmemişti: bu fiyat eski. Hesapta yine de o kullanıldı (belgelenmiş sıra).`
      : `İşlem azlığı veya tek bir aykırı işlem buna yol açabilir. Hesapta ${p.provider} kullanıldı (belgelenmiş sıra).`),
  'issue.oldPrice': (p, f) =>
    `${f.date(p.date)} tarihindeki ${f.amount(p.amount)} için kullanılan fiyat eski: ${p.provider} borsasında ${p.pair}, ${priceMoment(p.quietSince)} tarihinden beri hiç işlem görmemişti ve başka hiçbir borsada ` +
    `karşılaştırılacak bir fiyat yoktu. Hesapta son fiyat kullanıldı: ${f.price(p.unitPrice)} (değer ${f.eur(p.eur)}).`,
  'issue.unmatchedDeposit': (p, f) =>
    `${f.date(p.date)} tarihinde “${p.wallet}” cüzdanına ${f.amount(p.amount)} geldi, buna uyan bir çıkış yok.`,
  'issue.unmatchedWithdrawal': (p, f) =>
    `${f.date(p.date)} tarihinde “${p.wallet}” cüzdanından ${f.amount(p.amount)} çıktı, buna uyan bir giriş yok.`,
  'issue.labelCorrectionIgnored': (p, f) =>
    `Türü “${TX_LABEL_NAMES_TR[p.to] ?? p.to}” olarak değiştirmeniz (${f.date(p.date)}) uygulanmadı: ${p.needs === null ? 'böyle bir tür yok' : `${{ in: 'bu tür, gelen coinler içindir', out: 'bu tür, çıkan coinler içindir', both: 'bu tür, bir şeyin çıkıp bir şeyin geldiği alım satımlar içindir' }[p.needs]}, ${{ in: 'burada ise coin yalnızca geldi', out: 'burada ise coin yalnızca çıktı', both: 'burada ise bir şey çıktı ve bir şey geldi', fee: 'burada ise yalnızca bir ücret ödendi' }[p.has]}`}. Tür “${TX_LABEL_NAMES_TR[p.from]}” olarak kaldı.`,
  'issue.unsupported': (p, f) => `“${p.wallet}” cüzdanındaki ${f.date(p.date)} tarihli “${p.rawLabel}” işlemi henüz desteklenmiyor ve hesaba katılmadı.`,
  'issue.typeWithoutSide': (p, f) =>
    `“${p.wallet}” cüzdanındaki ${f.date(p.date)} tarihli işlem hesaba katılmadı: “${TX_LABEL_NAMES_TR[p.type]}” türü için ${{ in: 'yalnızca bir giriş', out: 'yalnızca bir çıkış', both: 'hem çıkış hem giriş' }[p.needs]} gerekir.`,
  'issue.unusableAmount': (p, f) =>
    `“${p.wallet}” içindeki ${f.date(p.date)} tarihli satırda olamayacak bir tutar var (${p.value}): hesaba katılmadı.`,
  'issue.replacementMissing': (p, f) =>
    `“${p.wallet}” cüzdanındaki ${f.date(p.date)} tarihli işlemi kendi kaydınızla değiştirdiniz, ama bu kayıt da hesaba katılmıyor: verilerde yok, hariç tutulmuş ya da kendisi değiştirilmiş.`,
  'advice.replacementMissing': () => 'Değiştirmeyi geri alın, asıl işlem yeniden hesaba katılır; ya da kendi kaydınızı yeniden girin. İkisi de hesaba katılmayacaksa asıl işlemi de hariç tutun.',
  'issue.incompleteTrade': (p, f) => `“${p.wallet}” cüzdanındaki ${f.date(p.date)} tarihli alım satımın yalnızca bir tarafı var; hesaba katılmadı.`,
  'issue.negativeFiat': (p, f) =>
    `“${p.wallet}” cüzdanındaki ${p.asset} bakiyesi ${f.date(p.date)} tarihinde sıfırın altına düşüyor: ${f.amount({ asset: p.asset, amount: p.balance })}. Muhtemelen bu hesaba yapılan bir ödeme veya bir coin satışı eksik.`,
  'issue.giftReceived': (p, f) => `“${p.wallet}” cüzdanına hediye: ${f.amount(p.amount)}. Hediye edenin alış tarihi ve maliyeti eksik.`,
  'issue.moneyInterest': (p, f) =>
    `“${p.wallet}” cüzdanındaki ${f.date(p.date)} tarihli ${f.amount(p.amount)} faiz (${f.eur(p.value)}) coinler için değil, para için ödendi. Sermaye geliridir (Anlage KAP) ve bu toplamların hiçbirinde yer almaz.`,
  'issue.hardForkSimplified': (p, f) =>
    `Hard fork ile “${p.wallet}” cüzdanına ${f.amount(p.amount)} geldi; verilerinize göre bunların doğduğu coinler o gün bu cüzdanda yoktu. Bu yüzden geldikleri gün edinilmiş sayılır.`,
  'issue.crossWalletTrade': (p, f) =>
    `${f.date(p.date)} tarihinde “${p.outWallet}” cüzdanından ${f.amount(p.out)} çıktı ve aynı anda “${p.inWallet}” cüzdanına ${f.amount(p.inn)} geldi. Bu tek bir alım mıydı? Gerçek fiyatı kullanmak için ikisini alım satım olarak bağlayın.`,
  'issue.reportableTrade': (p, f) =>
    `${f.date(p.date)} tarihinde yurt dışındaki bir platformda, “${p.wallet}” cüzdanında ${f.amount(p.out)} → ${f.amount(p.inn)}: değeri ${f.eur(p.value)}, yani ${f.eur(p.threshold)} sınırının üzerinde. ` +
    `Yurt dışındaki bir karşı tarafla yapılan bu büyüklükte bir işlemin Deutsche Bundesbank’a bildirilmesi gerekebilir; bu bir istatistik yükümlülüğüdür, verginin parçası değildir.`,
  'issue.delistingTrade': (p, f) =>
    `Platform ${f.date(p.taken)} tarihinde “${p.wallet}” cüzdanından ${f.amount(p.out)} aldı (listeden çıkarıldı), ${f.date(p.paid)} tarihinde ${f.amount(p.inn)} yatırdı. ` +
    `Her biri ayrı sayılır: alınan coinler piyasa değerinden satılmış, yatırılanlar piyasa değerinden alınmış sayılır.`,
  'issue.moneyTransfer': (p, f) =>
    `${f.date(p.left)} tarihinde “${p.from}” cüzdanından ${f.amount(p.out)} çıktı, ${f.date(p.arrived)} tarihinde “${p.to}” cüzdanına ${f.amount(p.inn)} geldi. ` +
    `Bağlı değiller: gelen para o gün, o günün kuruyla edinilmiş sayılır ve elde tutma süresi yeniden başlar.`,
  'issue.ambiguousTransfer': (p, f) =>
    `${f.date(p.date)} tarihinde “${p.from}” cüzdanından ${f.amount(p.amount)} çıktı ve “${p.linkedWallet}” cüzdanındaki girişle (${f.amount(p.linked)}) bağlandı. ` +
    `Ama “${p.otherWallet}” cüzdanına gelen ${f.amount(p.other)} da aynı ölçüde uyuyor ve eşleşmeden kalıyor (piyasa değerinden alım sayılır).`,
  'issue.unusualTradePrice': (p, f) =>
    `Elle girildi: ${f.date(p.date)} tarihinde “${p.wallet}” cüzdanında ${f.amount(p.out)} (piyasada yaklaşık ${f.eur(p.outEur)}) karşılığında ${f.amount(p.inn)} (yaklaşık ${f.eur(p.innEur)}). ` +
    `${p.times === null ? 'Bir tarafın neredeyse hiç değeri yok' : `Bir tarafın değeri diğerinin ${p.times} katı`}. Yanlış yere konmuş bir ondalık virgül veya yanlış tarafa yazılmış bir coin böyle görünür.`,
  'issue.unusualSwapPrices': (p, f) =>
    `${f.date(p.date)} tarihinde “${p.wallet}” cüzdanında takas: piyasada ${f.eur(p.outEur)} eden ${f.amount(p.out)}${p.outSource === null ? '' : ` (${p.outSource})`} karşılığında piyasada ${f.eur(p.innEur)} eden ${f.amount(p.inn)}${p.innSource === null ? '' : ` (${p.innSource})`}. ` +
    `${p.times === null ? 'Bir tarafın neredeyse hiç değeri yok' : `Bir tarafın değeri diğerinin ${p.times} katı`}; bu yüzden iki fiyattan biri büyük olasılıkla yanlış: örneğin aynı sembolü taşıyan başka bir coinin ya da neredeyse hiç işlem görmeyen bir piyasanın fiyatı.`,
  'issue.unusualMoneyPrice': (p, f) =>
    `${f.date(p.date)} tarihinde “${p.wallet}” cüzdanında ${p.bought ? 'alım' : 'satım'}: ${p.money.asset === 'EUR' ? f.eur(p.moneyEur) : `${f.amount(p.money)} (${f.eur(p.moneyEur)})`} karşılığında ${f.amount(p.coin)}, piyasada ${f.eur(p.marketEur)} (${p.source}). ` +
    `${p.times === null ? 'İki tutardan biri neredeyse sıfır' : `İki tutardan biri diğerinin ${p.times} katı`}. Yanlış yere konmuş bir ondalık virgül veya toplam yerine yazılmış tek coin fiyatı böyle görünür. Piyasa fiyatı aynı sembolü taşıyan başka bir coine de ait olabilir.`,
  'issue.fiatExchange': (p, f) => `Döviz bozdurma ${f.amount(p.out)} → ${f.amount(p.inn)} izlenmiyor (yabancı para takibi kapalı).`,
  'issue.assumedOwnWallet': () => 'Varsayım: coinler hâlâ sizin, verilerde olmayan bir cüzdana taşındı; satış yok.',
  'issue.assumedMarketPurchase': (p, f) => `Varsayım: geldiği gün piyasa değerinden alındı${p.value === null ? '' : ` (${f.eur(p.value)})`}.`,
  'issue.assumedSwapPrices': (p, f) => `Varsayım: iki fiyat da doğru; ${f.amount(p.out)}, ${f.eur(p.proceeds)} karşılığında satıldı, ${f.amount(p.inn)} için ${f.eur(p.cost)} ödendi.`,
  'issue.assumedReliablePrice': (p, f) =>
    `Varsayım: ${p.asset} fiyatı doğru, çünkü bu coin birçok büyük piyasada işlem görüyor; ${f.amount(p.out)}, ${f.eur(p.value)} karşılığında satıldı, ${f.amount(p.inn)} için de aynı tutar ödendi.`,
  'issue.cameBack': (p, f) =>
    `${f.date(p.left)} tarihinde “${p.wallet}” cüzdanından ${f.amount(p.sent)}, verilerde bulunmayan bir hedefe çıktı; ${f.date(p.back)} tarihinde aynı cüzdana verilerde bulunmayan bir kaynaktan ${f.amount(p.received)} geldi.`,
  'issue.assumedCameBack': () => 'Varsayım: aynı coinler geri geldi. Bu ne satış ne de alıştır; alış tarihleri ve fiyatları korunur.',
  'issue.fittingLinks': (p, f) =>
    `Bunlar birbirine ait olabilir: ${p.left.map((m) => `${f.date(m.date)} tarihinde “${m.wallet}” cüzdanından ${f.amount(m.amount)} çıktı`).join(', ')}; ${p.arrived.map((m) => `${f.date(m.date)} tarihinde “${m.wallet}” cüzdanına ${f.amount(m.amount)} geldi`).join(', ')}.`,
  'issue.assumedZeroCost': () => 'Varsayım: satış günü 0 € karşılığında edinildi; satış bedelinin tamamı vergiye tabi.',
  'issue.assumedNoCurrencyGain': () => 'Varsayım: bu kısımda kur kazancı yok.',
  'issue.assumedGift': () => 'Varsayım: maliyet 0 €, alış günü olarak geldiği gün.',
  'issue.assumedGiftOfMoney': () => 'Varsayım: geldiği gün, o günkü değerinden alındı.',
  'issue.giftOriginNotApplied': () => 'Bunun için girilen hediye eden alımları kullanılmadı: miktarların toplamı hediyeyi tutmuyor ya da biri hediyenin gelişinden sonraki bir tarihi taşıyor.',

  /* What the user can do about a notice: shown in the app, left out of documents -------- */
  'advice.openMarginShort': () => `Geri aldıysanız, o alımın türünü “${TX_LABEL_NAMES_TR['margin-trade']}” yapın; kendi coinlerinizse alımları eksik.`,
  'advice.unknownLoan': () => `Krediyi içe aktarın (“${TX_LABEL_NAMES_TR['loan-received']}”).`,
  'advice.reportableTrade': () =>
    'Sizin için geçerli olup olmadığına Bundesbank’ın dış ticaret bildirimi açıklamalarından bakın; bildirimler onun bildirim portalından (AMS) yapılır, 2025 yılından itibaren izleyen ayın 7. iş gününe kadar. O gün geçtiyse sonradan bildirimin gerekip gerekmediğini ve nasıl yapılacağını Bundesbank’a sorun.',
  'advice.delistingTrade': (p) => `${p.inn}, ${p.out} için ödenen karşılıksa ikisini tek bir alım satım olarak bağlayın: ${p.out} o zaman bunun karşılığında satılmış sayılır.`,
  'advice.moneyTransfer': () =>
    'Aynı paraysa ikisini transfer olarak bağlayın: edinildiği gün ve maliyeti korunur. Başka bir paraysa bunu belirtin.',
  'advice.missingPrice': () => 'Değeri elle girin.',
  'advice.uncertainPrice': () => 'Hangi fiyatın doğru olduğuna bakın ve onu seçin.',
  'advice.oldPrice': () => 'Bu fiyatı bırakın ya da daha iyi bir fiyat girip nereden aldığınızı belirtin.',
  'advice.unmatchedDeposit': () => 'Kendi cüzdanınızdan geldiyse o cüzdanı içe aktarın; başka bir yerde satın aldıysanız ödemeyi bağlayın.',
  'advice.unmatchedWithdrawal': () => 'Kendi cüzdanınıza gittiyse o cüzdanı içe aktarın; sattıysanız, harcadıysanız veya hediye ettiyseniz türünü değiştirin.',
  'advice.restOutside': () => 'Onlar da cüzdanlarınızdan birine ulaştıysa o girişi de aynı çıkışa bağlayın.',
  'advice.arrivedMore': () => 'Başka bir çıkışınızdan geldiyse o çıkışı da aynı girişe bağlayın.',
  'advice.cameBack': () => 'Aynı coinlerse bunu onaylayın. Onları başka yerde sattıysanız ve bunları yeniden aldıysanız bağlantıyı kaldırın ve çıkışın türünü belirtin.',
  'advice.fittingLinks': () => 'Aynı coinlerse onları bağlayın: alış tarihleri ve fiyatları korunur.',
  'advice.giftReceived': () => 'Doğru elde tutma süresi için hediye edenin alış tarihini ve maliyetini girin.',
  'advice.feeKeptBack': () =>
    'Bu ücreti platform ödülden kestiyse yalnızca gelen tutar hesaba katılır: bu işlemi hesaplamadan çıkarın ve gelen tutarı ücretsiz olarak elle girin.',
  'issue.accepted': () => 'Buna baktınız ve hesaplandığı gibi bıraktınız.',
  'issue.confirmed': (p) =>
    ({
      'protocol-surplus': 'Bunun protokolün getirisi olduğunu, eksik bir yatırma olmadığını onayladınız.',
      'transfer-loss': 'Farkın bu transferin ücreti olduğunu onayladınız.',
      'transfer-rest': 'Ulaşmayan miktarın ücret olmadığını, coinlerin başka bir yerde veya kayıp olduğunu onayladınız.',
      'came-back': 'Aynı coinlerin geri geldiğini onayladınız.',
      'business-question': 'Bunun ara sıra yapıldığını, işletme olmadığını belirttiniz.',
      'same-coin-trade': 'Coinlerin yalnızca taşındığını onayladınız.',
      'unusual-trade-price': 'İki tarafın da doğru olduğunu, değerleri çok farklı olsa da onayladınız.',
      'protocol-mix': 'Tüm bu yatırmaların tek bir protokolde olduğunu onayladınız.',
      'protocol-rest': 'Kalanın hâlâ protokolde olduğunu onayladınız.',
      'protocol-gone': 'Kalanın geri gelmeyeceğini belirttiniz.',
      'lost-coins': 'Bu coinlerin kaybolduğunu onayladınız; zarar indirilmiyor.',
      'forced-liquidation': 'Bu likidasyonun satış sayıldığını onayladınız.',
      'loan-view': 'Ödünç almanın alım, geri ödemenin satış sayılmadığını onayladınız.',
      'pool-view': 'Havuza giriş ve çıkışın takas sayılmadığını onayladınız.',
      'prediction-market': 'Bu sonucun burada seçilen görüşe göre sayıldığını onayladınız.',
      'hard-fork-simplified': 'Bu coinlerin geldikleri gün 0 € karşılığında edinilmiş sayıldığını onayladınız.',
      'money-interest': 'Bu faizin bu hesaplamanın dışında dikkate alındığını belirttiniz.',
      'foreign-currency': 'Bu döviz işleminin bu hesaplamanın dışında dikkate alındığını belirttiniz.',
      'reportable-trade': 'Bundesbank’a bildirim konusunun çözüldüğünü belirttiniz.',
      'unmatched-withdrawal': 'Bu coinlerin verilerde yer almayan kendi cüzdanınıza gittiğini belirttiniz.',
      'possible-cross-wallet-trade': 'Bunların bir takas değil, iki ayrı işlem olduğunu belirttiniz.',
      'possible-delisting-trade': 'Ödemenin listeden çıkarmada alınan coinler için olmadığını belirttiniz.',
      'own-money': 'Bu paranın size ait olduğunu ve verilerinizdeki hesapların dışından geldiğini belirttiniz.',
      // confirmed: end
    } satisfies Record<ConfirmedAssumption, string>)[p.what],
  'issue.protocolSurplus': (p, f) =>
    `“${p.place}” kaydından, konulanın üstüne ${f.amount(p.amount)} (${f.eur(p.value)}) geri geldi. Orada en fazla ${f.amount(p.most)} durmuştu: verilerde büyük olasılıkla bir yatırma eksik.`,
  'issue.assumedProtocolYield': () =>
    'Varsayım: bu, coinleri orada bırakmanın getirisidir; o günkü değeri kadar gelir sayılır.',
  'advice.protocolSurplus': () =>
    'Protokole yapılan bir yatırma eksikse onu ekleyin veya geldiği cüzdanı içe aktarın. Gerçekten getiriyse onaylayın.',
  'issue.transferLoss': (p, f) =>
    `“${p.from}” cüzdanından gönderilen ${f.amount(p.sent)} içinden ${f.amount(p.missing)} (${p.value === null ? '' : `${f.eur(p.value)}, `}${f.num(p.share)} %) “${p.to}” cüzdanına ulaşmadı. Bir ağ ücreti nadiren bu kadar yüksektir.`,
  'issue.assumedNoTransferFee': () =>
    'Varsayım: iki kayıt tek bir transferdir; ulaşmayan coinler için kimse bir karşılık vermedi: satılmış sayılmaz.',
  'advice.transferLoss': () =>
    'İşleme cüzdanda veya borsada bakın. Ücret idiyse bunu belirtin: o zaman bu coinler piyasa değerinden satılmış sayılır. Coinler başka bir yerdeyse veya kaybolduysa bunu onaylayın; iki kayıt ayrı hareketlerse bağlantıyı kaldırın.',
  'issue.businessQuestion': (p, f) =>
    `${p.year} yılında madencilik veya kendi node’unuz (düğüm) için ${p.count} ödül, değeri ${f.eur(p.value)}. Tekrarlanarak yapılıyor ve kâr getirmeye elverişliyse tutarı ne olursa olsun bu bir işletmedir (§ 15 EStG).`,
  'issue.assumedNoBusiness': () =>
    'Varsayım: ara sıra yapıldı, işletme değil. Ödüller diğer gelir (§ 22 Nr. 3), coinler özel mal varlığıdır.',
  'advice.businessQuestion': () =>
    'Belirleyici olan: ne kadar süre yaptığınız, bunun için cihaz alıp almadığınız, elektrik ve aşınmadan sonra kâr kalıp kalmadığı ve kayıtlı bir işletme olup olmadığı.',
  'advice.servicesCosts': () =>
    'Bu gelir için masraflarınız (donanım, elektrik, yazılım) veya bu türden başka geliriniz (komisyon, ara sıra eşya kiralama) oldu mu? İkisini de belirtin: muafiyet sınırı, masraflar düşüldükten sonra hepsinin toplamına uygulanır.',
  'issue.sameCoinTrade': (p, f) =>
    `${f.date(p.date)}, “${p.wallet}”: tek işlemde ${f.amount(p.out)} verildi ve ${f.amount(p.inn)} alındı, iki tarafta da aynı coin.`,
  'sameCoin.noSale': () =>
    'Bir coinin aynı coinle takası satış değildir: satış için coinlerin başkasına geçmesi veya karşılığında başka bir coin alınması gerekir. Alış tarihleri ve maliyetler korunur.',
  'sameCoin.less': (p, f) =>
    `${f.amount(p.amount)} eksik geri geldi: bu hareketin ücreti sayılır.`,
  'sameCoin.more': (p, f) =>
    `${f.amount(p.amount)} fazla geri geldi: nereden geldikleri bilinmediği için piyasa değerinden (${f.eur(p.value)}) alınmış sayılırlar.`,
  'advice.sameCoinTrade': () =>
    'Bir hareket idiyse onaylayın. İki farklı coin aynı adı taşıyorsa veya bir satış ve bir alım idiyse bu satırı hariç tutun ve ne olduğunu elle girin.',
  'advice.typeWithoutSide': () => 'Çıkış ve girişe uyan bir tür seçin ya da işlemi hariç tutup elle girin.',
  'advice.unusableAmount': () =>
    'Tutara kaynağında bakın. Sonra bu satırı hariç tutun ve işlemi elle girin.',
  'issue.protocolMix': (p, f) =>
    `“${p.place}” içinden ${f.amount(p.amount)} geri geldi; orada birden çok açık yatırma vardı. Bu miktar, yatırmalardan birinin tutarından ${f.amount(p.yield)}${p.value ? ` (${f.eur(p.value)})` : ''} fazla. Hangi yatırmanın hangi protokolde olduğu verilerden anlaşılmıyor.`,
  'issue.protocolMixPool': (p, f) =>
    `“${p.place}” kaydından ${f.amount(p.amount)} geri geldi; orada birden çok açık yatırma vardı. ${p.kept.map((a) => f.amount(a)).join(' ve ')} havuzda kalmış ve takas edilmiş sayılıyor, ama bir kısmı başka bir protokolde olabilir.`,
  'issue.assumedOneProtocol': () =>
    'Varsayım: hepsi tek bir protokol. Önce konulan coinler geri gelir; getiri ancak tüm yatırmaların toplamından fazlası geri geldiğinde sayılır.',
  'advice.protocolMix': () =>
    'Bunlar farklı protokollerse geri gelen yatırmayı seçin. Tek ve aynı protokolse onaylayın.',
  'issue.protocolRest': (p, f) =>
    `“${p.place}” içinde en çok ${f.amount(p.most)} vardı. ${f.date(p.date)} tarihindeki son geri dönüşten sonra orada hâlâ ${f.amount(p.rest)} görünüyor (alış maliyeti ${f.eur(p.costEur)}).`,
  'issue.assumedStillThere': () =>
    'Varsayım: hâlâ orada duruyor ve sizindir. Varlıklarınıza dahildir.',
  'advice.protocolRest': () =>
    'Hâlâ protokoldeyse onaylayın. Protokol kesin olarak daha az geri verdiyse (kayıp, ceza, saldırı) kalanın geri gelmeyeceğini belirtin.',
  'advice.moneyInterest': () =>
    'Alman vergisi kesilmediyse faiz Anlage KAP’ta beyan edilir: onu o yılın diğer sermaye gelirine ekleyin. Vergi, Alman bankalarının yaptığı gibi kesildiyse yapılacak bir şey kalmaz. Coinler için bir ödülse türü staking’dir.',
  'advice.ambiguousTransfer': () => 'Coinlerin gerçekte hangi cüzdana geldiğine bakın.',
  'advice.unusualTradePrice': () =>
    'Rakamlar doğruysa (örneğin bir P2P veya OTC fiyatı) onaylayın. Biri yanlışsa kaydı düzeltin.',
  'advice.unusualMoneyPrice': () => 'Tutarları platformun dökümüyle karşılaştırın. Biri yanlışsa işlemi düzeltin. Doğruysa (örneğin özel bir satışta) bunu onaylayın.',
  'advice.unusualSwapPrices': () =>
    'Takasın değerini belirtin: genellikle iki coinden daha tanınmış olanın değeridir. İki fiyat da doğruysa (fiyatı sert dalgalanan bir coin, küçük bir piyasada büyük bir emir) bunu onaylayın.',

  /* what an issue means for the tax ------------------------------------------ */
  'impact.missingHistory': (p, f) =>
    `Eksik coinler satış günü 0 € karşılığında alınmış sayılır: ${p.year} yılındaki kazancın ${f.eur(p.gain)} kadarı bu varsayıma dayanıyor. Gerçek alımla kazanç, en fazla bu tutar kadar daha düşük olur.`,
  'impact.protocolSurplus': (p, f) =>
    `${p.year} yılındaki ${f.eur(p.value)} gelir buna dayanıyor. Bir yatırma eksikse bunlar kendi coinlerinizdir: gelir yoktur, alış tarihleri ve fiyatları korunur.`,
  'impact.transferLoss': (p, f) =>
    `Satış sayılmadı. Transferin ücreti olsaydı bu coinler satılmış sayılırdı: ${p.year} yılında ${f.eur(p.gain)} vergiye tabi sonuç.`,
  'impact.businessQuestion': (p, f) =>
    `İşletme olarak: ${p.year} yılındaki ${f.eur(p.value)} diğer gelir yerine işletme geliri olurdu (Anlage G)${p.sold ? `; bu coinlerin şimdiye kadarki satış sonucu (${f.eur(p.gain)}) da orada tümüyle vergiye tabi olurdu` : ''}. Bunun ne kadar vergi anlamına geldiği işletme giderlerine bağlıdır.`,
  'impact.sameCoinTrade': (p, f) =>
    `Şu anda bunun için vergi hesaplanmıyor. Bu coinlerin satışı olsaydı o günkü değerleriyle (${f.eur(p.value)}) hesaplanması gerekirdi.`,
  'impact.protocolMix': (p, f) =>
    `Yatırmalardan biri tümüyle geri geldiyse yaklaşık ${f.eur(p.value)} onun ${p.year} yılındaki getirisidir, sonraki getiri de o kadar az olur.`,
  'impact.protocolMixPool': () =>
    'Başka bir yatırma söz konusuysa havuz farklı miktarları takas etmiş olurdu: bu takasın kazancı ve yılı farklı olurdu.',
  'impact.noDisposal': () => 'Satış yok: coinler elden çıkarılmadan gitti (transfer, hediye, kayıp). Eksik alım hiçbir sonucu değiştirmez.',
  'impact.missingMoney': (p) =>
    `Eksik para için kazanç varsayılmaz. Harcanmadan önceki son bir yıl içinde başka bir kurdan alındıysa aradaki fark ${p.year} yılının kazancı veya zararıdır.`,
  'impact.noGainAssumed': () => 'Eksik birimler için kazanç varsayılmaz, bu yüzden hiçbir vergi tutarı onlara bağlı değildir.',
  'impact.zeroCostSold': (p, f) =>
    `Bu coinler geldikleri gün 0 € karşılığında edinilmiş sayılır. Şimdiye kadar bir yıl içinde satılan birimlerde ${f.eur(p.gain)} kazanç bu varsayıma dayanıyor (${p.years}).`,
  'impact.zeroCostNotSold': () =>
    'Bu coinler geldikleri gün 0 € karşılığında edinilmiş sayılır. Şimdiye kadar hiçbiri bir yıl içinde satılmadı; henüz hiçbir vergi tutarı buna bağlı değil.',
  'impact.givenMoneySpent': (p, f) =>
    `Bu para geldiği gün, o günkü değerinden edinilmiş sayılır. Şimdiye kadar bir yıl içinde harcanan kısımda ${f.eur(p.gain)} tutarındaki sonuç bu varsayıma dayanıyor (${p.years}).`,
  'impact.givenMoneyNotSpent': () =>
    'Bu para geldiği gün, o günkü değerinden edinilmiş sayılır. Şimdiye kadar hiçbir kısmı bir yıl içinde harcanmadı; henüz hiçbir vergi tutarı buna bağlı değil.',
  'impact.possibleIncome': (p, f) =>
    `Piyasa değerinden (${f.eur(p.value)}) alım sayıldı: vergi yok. Bir ödülse (staking, faiz, bonus) ${p.year} yılında ${f.eur(p.value)} tutarında gelirdir. Airdrop ise yalnızca karşılığında bir şey yaptıysanız gelir sayılır.`,
  'impact.purchasedElsewhere': (p, f) =>
    `Piyasa değerinden (${f.eur(p.value)}) alım sayıldı. Aynı anda başka bir cüzdandan para çıktı, muhtemelen bu alım için. İkisi tek işlem olarak bağlanırsa coinler ödenen tutara alınmış sayılır.`,
  'impact.depositSold': (p, f) =>
    `Bunun bir kısmı ${p.year} yılında, bir yıl dolmadan ${f.eur(p.gain)} kazançla satıldı; kazanç, geldiği andaki piyasa değerine göre hesaplandı. Gerçek alış tarihi ve fiyatıyla bu kazanç değişir; coinler bir yıldan daha önce alındıysa vergisizdir.`,
  'impact.possibleSale': (p, f) =>
    `Kendi cüzdanınıza taşıma sayıldı: vergi yok. Coinleri sattıysanız veya harcadıysanız (değer ${f.eur(p.value)}), ` +
    (Math.abs(Number(p.gain)) < 0.005
      ? 'bundan ne kazanç ne de zarar doğar.'
      : `bir yıl veya daha kısa süre elde tutulan birimler ${p.year} yılında ${f.eur(p.gain)} vergiye tabi sonuç doğurur.`),
  'impact.possibleSaleTaxFree': (p, f) =>
    `Kendi cüzdanınıza taşıma sayıldı. Coinleri satmış veya harcamış olsanız bile (değer ${f.eur(p.value)}): her birim bir yıldan uzun süre elde tutuldu, yani vergisiz.`,
  'impact.possibleSaleUnheld': (p, f) =>
    `Bunun ${f.amount(p.amount)} kadarı verilerinize göre cüzdanda yoktu: bir satışta bu birimler, alımları bulunana kadar 0 € karşılığında alınmış sayılırdı.`,
  'impact.withdrawalWithoutHoldings': () =>
    'Verilerinize göre cüzdanda bu coinlerden hiç yoktu, bu yüzden olası bir satışın kazancı hesaplanamaz; önce eksik alımı veya girişi bulun.',
  'impact.crossWalletPrice': (p, f) =>
    `Coinler, ödenen ${f.eur(p.paid)} yerine piyasa değerinden (${f.eur(p.market)}) alınmış sayılır. Aradaki fark, bir yıl içinde satılırlarsa kazancı değiştirir.`,
  'impact.delistingPrice': (p, f) =>
    `Alınan coinler, karşılığında ödenen ${f.eur(p.paid)} yerine piyasa değerinden (${f.eur(p.market)}) satılmış sayılır. Aradaki fark, bir yıl veya daha kısa süre elde tutuldularsa kazancı değiştirir.`,
  'impact.delistingUnpriced': (p, f) =>
    `O gün ${p.coin} için piyasa fiyatı yok, bu yüzden alınan coinler 0 € karşılığında satılmış sayılır. Bağlanırsa karşılığında ödenen tutara satılmış sayılır: ${f.eur(p.paid)}.`,
  'impact.delistingYear': (p) => `Tek bir alım satım olarak kazanç veya zarar ${p.soldYear} yılında değil, ödemenin geldiği ${p.year} yılında sayılır.`,
  'impact.moneyLinked': (p, f) =>
    `Bağlandığında gelen para edinildiği günü ve maliyetini korur: ${p.year} yılında bundan harcanan veya bozdurulan kısım vergiye tabi sonuca ${f.eur(p.now)} yerine ${f.eur(p.then)} ekler.`,
  'impact.moneyLinkedNotSold': () => 'Gelen paradan şimdiye kadar hiçbir şey vergiye tabi bir sonucu değiştirmedi. Bağlandığında para edinildiği günü ve maliyetini korur.',
  'impact.ambiguousDeposit': (p, f) =>
    p.value === null
      ? 'Diğer giriş piyasa değerinden alım sayılır; değeri bilinmiyor.'
      : `Diğer giriş piyasa değerinden (${f.eur(p.value)}) alım sayılır. İkisi aynı coinlerse iki kez sayılıyor.`,
  'impact.unusualTradePrice': (p, f) =>
    `Hesapta bu rakamlar kullanılır. Biri yanlışsa bir satış bedeli veya alış fiyatı en fazla ${f.eur(p.difference)} değişir.`,
  'impact.onePriceForBoth': (p, f) =>
    `İki taraf da aynı değerle sayılır. Diğer fiyat ya da iki fiyat birden doğruysa bir satış bedeli veya alış fiyatı en fazla ${f.eur(p.difference)} değişir.`,
  'impact.cameBack': (p, f) =>
    `Başka coinlerse, gelenler ${f.date(p.date)} tarihinde ${f.eur(p.value)} karşılığında alınmış sayılır ve bunlardan bir yıl içinde satılanların kazancı değişir.`,
  'impact.linked': (p, f) =>
    `Bağlanınca gelen coinler, çıkanların alış tarihlerini ve fiyatlarını korur: bunlardan ${p.year} yılında satılanlar vergiye tabi sonuca ${f.eur(p.now)} yerine ${f.eur(p.then)} ekler.`,
  'impact.linkedArrival': () => 'Gelenle bağlanırsa bu coinler hiç satılmamış olur; bunun neyi değiştirdiği girişle ilgili soruda yazar.',
  'impact.linkedNotSold': () => 'Gelen coinlerden şimdiye kadar hiçbiri bir yıl içinde satılmış sayılmıyor. Bağlanınca coinler alış tarihlerini ve fiyatlarını korur ve önce cüzdandaki en eskiler satılır.',
  'impact.unknownValue': () => 'Değeri bilinmiyor, bu yüzden vergiye etkisi hesaplanamaz; siz girene kadar 0 € sayılır.',
  'impact.unknownRate': () =>
    'Siz bir değer girene kadar bu parayla alınıp satılan coinler kendi piyasa fiyatıyla hesaplanır. Gerçekten ödenen kurla kazanç daha yüksek veya daha düşük olabilir.',
  'impact.priceDoubt': (p, f) => `Diğer borsanın fiyatıyla değer ${f.eur(p.value)} yerine ${f.eur(p.checkValue)} olurdu.`,
  'impact.oldPrice': (p, f) =>
    `Coinlerin gerçekte ne kadar ettiği bilinmiyor: siz başka bir fiyat girene kadar sonuçta ${f.eur(p.value)} olarak yer alıyor.`,
  'impact.oldPriceHeld': (p, f) => `Vergiye tabi hiçbir sonuç bu ${f.eur(p.value)} tutarına dayanmıyor: başka bir fiyat şimdilik vergiyi değiştirmez.`,
  'impact.notCalculated': (p, f) =>
    p.value === null
      ? 'Hesaba katılmadı; değeri bilinmiyor.'
      : `Hesaba katılmadı: ${f.eur(p.value)} değeri hiçbir yerde yer almıyor.`,
  'impact.labelIgnored': () => 'İçe aktarılan tür kullanılıyor; bunun vergiyi değiştirip değiştirmediği, işlemin gerçekte ne olduğuna bağlıdır.',
  'impact.together': (p) => `Tek başına bu, vergiyi değiştirmez. ${p.year} yılının diğer açık sorularıyla birlikte değiştirebilir: Sınırlar yılın toplamı için geçerlidir.`,
  'impact.foreignMoney': () => 'Bu döviz işlemi hiçbir vergi tutarına girmiyor. Yabancı paralar izlenirse (bir ayar) bu paralarla yapılan tüm bozdurma ve ödemeler birlikte sayılır:',
  'impact.possibleRewardMissing': (p, f) => `Eksik coinler bir ödül (staking, faiz) olsaydı, ${p.year} yılında ${f.eur(p.value)} diğer gelir eklenirdi.`,
  'impact.olderFirst': (p, f) =>
    `Önce en eski coinler satılır. Bunlar diğerlerinden önce alınmış olsaydı ${p.year} yılındaki satışlar önce bunları kullanır ve vergiye tabi sonuca ${f.eur(p.now)} yerine ${f.eur(p.then)} eklerdi.`,
  'impact.loanLater': (p, f) =>
    `Kredi verilerde olsaydı kendi coinleriniz hâlâ orada olurdu ve ${p.year} yılındaki sonraki satışlar onları kullanırdı: o zaman vergiye tabi sonuca ${f.eur(p.now)} yerine ${f.eur(p.then)} eklerdi.`,
  'impact.costOpen': (p, f) =>
    `Bir yıl içinde satılanların ${f.eur(p.sold)} tutarındaki kısmı, alış fiyatı bilinmeyen coinlerden olabilir. Daha pahalıya alındılarsa bu, mahsup edebileceğiniz bir zarardır.`,
  'impact.asTwo': (p, f) =>
    `O zaman iki taraf için ayrı ayrı soru sorulur. Gelen coinler ödülse ${p.incomeYear} yılında ${f.eur(p.income)} gelirdir.` +
    (p.gain === null ? '' : ` Çıkan coinler satıldıysa ${p.gainYear} yılında ${f.eur(p.gain)} vergiye tabi sonuç doğurur.`),
  'impact.noTransfer': () => 'Çıkan ve gelen coinler, birbiriyle ilgisi olmayan iki ayrı hareket de olabilir.',
  'impact.notTaxedAsFee': () => 'Transferin ücreti sayılırsa bu coinler satılmış olur, ama vergisiz: hepsi bir yıldan uzun süre elde tutuldu.',
  'impact.protocolRest': () =>
    'Bu coinler orada durduğu sürece hiçbir vergi tutarını değiştirmez. Geri gelmeyeceklerse kayıp sayılırlar; bu zararın düşülüp düşülmeyeceği ayrı bir sorudur.',
  'impact.missingMoneyIn': () => 'Bu hesaba yapılmış eksik bir ödeme vergiyi değiştirmez. Eksik bir coin satışı ise değiştirir: kazancı vergiye tabi olabilir.',
  'impact.missingMoneySpent': (p) =>
    `Bu hesaptaki ${p.asset} harcandı veya bozduruldu; eksik kısmın kaça alındığı bilinmiyor. Kur farklıysa aradaki fark kazanç veya zarardır.`,
  'impact.otherSalePrice': () =>
    'Bu, o günkü piyasa fiyatıyla geçerlidir. Coinleri başka bir tutara sattıysanız ya da kaybettiyseniz ve zararın sayılmasını istiyorsanız sonuç farklı olur: o zaman bu soruyu yanıtlayın.',
  'impact.noTaxEffect': () => 'Hiçbir vergi tutarını değiştirmez.',
  'impact.openShort': (p, f) => `Bu satışın (satış bedeli ${f.eur(p.proceeds)}) kazancı veya zararı, coinler yerine konana kadar belli değildir; 0 € sayılır.`,
  'impact.unknownLoan': (p, f) =>
    `Bu varsayım nedeniyle hesapta ${f.eur(p.gain)} vergiye tabi sonuç var; kredi geri ödemek ise satış değildir.`,
  'impact.taxPrivateSales': (p, f) =>
    `Özel satışlar ${p.year}: net sonuç ${f.eur(p.before)} → ${f.eur(p.after)}; ${taxablePart(p, f, TAXABLE, `muafiyet sınırı ${f.eur(p.limit)}, başka yılların zararları düşülmeden önce`)}.`,
  'impact.taxOtherIncome': (p, f) =>
    `Diğer gelirler ${p.year}: ${f.eur(p.before)} → ${f.eur(p.after)}; ${taxablePart(p, f, TAXABLE, `muafiyet sınırı ${f.eur(p.limit)}`)}.`,
  'impact.taxCapital': (p, f) =>
    `Sermaye geliri ${p.year}: ${f.eur(p.before)} → ${f.eur(p.after)}; ${taxablePart(p, f, { ...TAXABLE, taxable: `tasarruf istisnasından (${f.eur(p.allowance)}) sonra vergiye tabi:` }, 'başka yılların zararları düşülmeden önce')}.`,

  /* the range of a year's result --------------------------------------------- */
  'range.result': (p, f) =>
    `${{ 'private-sales': 'Özel satışlar', 'other-income': 'Diğer gelirler', 'capital-income': 'Sermaye geliri' }[p.pot]} ${p.year}: hesaplanan sonuç ${f.eur(p.result)}; açık sorulara verilecek başka yanıtlarla ${f.eur(p.low)} ile ${f.eur(p.high)} arasında.`,
  'range.method': () =>
    'Her uç için her açık soruya, sonucu o yöne daha çok götüren yanıt verilir; iki sorunun ortak konusu bir kez sayılır. Yanıtlar, verilerin euro olarak ifade etmeye izin verdikleridir: örneğin eksik coinler, vergiye tabi kazanç olmadan satılmış sayılır; satıldıklarından daha pahalıya alınmış olsalardı sonuç daha da düşük olurdu. Başka yıllardan gelen veya başka yıllara taşınan zararlar dahil değildir.',

  /* kullanıcının kendi hesabıyla karşılaştırma --------------------------------- */
  'compare.way': (p) =>
    ({
      'transfers-sold': 'Kendi cüzdanlarınız arasındaki transferler satış ve yeni alım sayılıyor',
      'transfers-new-purchase': 'Başka bir cüzdanınıza gelen coinler o gün alınmış sayılıyor',
      'one-queue': 'Tüm cüzdanlar tek sıra: nerede olurlarsa olsunlar önce en eski coinler satılıyor',
      'queue-per-wallet': 'Her cüzdanın kendi sırası var',
      'last-in-first-out': 'En son alınan coinler önce satılıyor (LIFO)',
      'average-cost': 'Tek tek alımlar yerine ortalama alış fiyatı',
      'fees-left-out': 'Ücretler hesaba katılmamış',
      'fee-coins-not-sold': 'Ücret olarak ödenen coinler satılmış sayılmıyor',
      'swap-fee-in-cost': 'Takas ücreti yeni coinin fiyatına ekleniyor',
      'swap-fee-in-sale': 'Takas ücreti kazancı hemen azaltıyor',
      'swaps-not-sold': 'Bir coini başka bir coinle takas etmek satış sayılmıyor',
      'rewards-cost-nothing': 'Ödüllerin alış fiyatı 0 €',
      'rewards-left-out': 'Ödüller eksik',
      'tax-free-too': 'Bir yıldan uzun tutulan coinlerin kazancı da sayılmış',
      'rewards-added': 'Ödüller satışların sonucuna eklenmiş',
      'wallet-left-out': `“${p.wallet}” cüzdanı eksik`,
    } satisfies Record<WayId, string>)[p.way],
  'compare.here': (p) =>
    ({
      'transfers-sold': 'Kendi cüzdanlarınız arasındaki transfer satış değildir: coinler alış tarihini ve fiyatını korur.',
      'transfers-new-purchase': 'Kendi cüzdanlarınız arasındaki transfer yeni bir alım değildir: coinler ilk alımın tarihini ve fiyatını korur.',
      'one-queue': 'Burada BMF yazısında olduğu gibi her cüzdanın kendi sırası var: satışta, çıktığı cüzdandaki en eski coinler kullanılır. Burada değiştirmeniz gereken bir şey yok.',
      'queue-per-wallet': 'Burada tüm cüzdanlar tek sıra sayılıyor: ayarlarınızda böyle seçilmiş. BMF yazısı her cüzdanı ayrı ele alır.',
      'last-in-first-out': 'Burada BMF yazısında olduğu gibi önce ilk alınan coinler satılır.',
      'average-cost': 'BMF yazısı maliyet için ikisine de izin verir: cüzdandaki ortalama fiyat veya ilk giren ilk çıkar (FIFO). Bu hesaplama hem maliyet hem elde tutma süresi için FIFO kullanır. Seçilen yöntem, bir cüzdandaki coin tamamen satılana kadar geçerlidir: önceki beyannamelerde ortalama fiyat kullanıldıysa yıllar birbirine uymaz.',
      'fees-left-out': 'Burada alım ücretleri maliyeti artırır, satış ücretleri kazancı azaltır.',
      'fee-coins-not-sold': 'Burada ücret olarak ödenen coinler piyasa değerinden satılmış sayılır. BMF yazısı bunu açıkça söylemez; başka bir görüş de vardır.',
      'swap-fee-in-cost': 'Burada takas ücreti satışın bir gideridir ve hemen hesaba katılır. Yeni coinin fiyatına eklenirse ancak o coin satıldığında hesaba katılır.',
      'swap-fee-in-sale': 'Burada takas ücreti yeni coinin fiyatının bir parçasıdır: ayarlarınızda böyle seçilmiş.',
      'swaps-not-sold': 'Takas, verilen coinin satışı ve alınan coinin alımıdır; ikisi de piyasa değerinden sayılır. Yeni coinin elde tutma süresi o gün başlar.',
      'rewards-cost-nothing': 'Burada ödül, geldiği günkü değeriyle gelirdir ve bu değer onun alış fiyatı olur. 0 € alınsaydı aynı değer iki kez sayılırdı: gelir olarak ve kazanç olarak.',
      'rewards-left-out': 'Burada ödüller diğerleri gibi coinlerdir: geldiklerinde gelir sayılır, sıraları gelince satılırlar.',
      'tax-free-too': 'Bir yıldan uzun tutulan coinler vergisiz satılır. Kazançları gösterilir, ama vergiye tabi sonuca girmez.',
      'rewards-added': 'Ödüller, kendi muafiyet sınırı (Freigrenze) olan başka bir gelir türüdür. Burada satışların sonucunda değil, yanında yer alırlar.',
      'wallet-left-out': `Burada “${p.wallet}” cüzdanı dahil. Bu bir kural meselesi değildir: işlemleri ya iki hesapta da olmalı ya da hiçbirinde.`,
    } satisfies Record<WayId, string>)[p.way],
  'compare.advice': (p) =>
    ({
      'transfers-sold': 'Bu transferlerden biri başka birine mi gitti? O zaman ayrıntılarında bağlantıyı kaldırın.',
      'transfers-new-purchase': 'Bu transferlerden biri başka birinden mi geldi? O zaman ayrıntılarında bağlantıyı kaldırın.',
      'queue-per-wallet': 'Her cüzdan için ayrı sıra ayarlarda seçilebilir.',
      'fee-coins-not-sold': 'Diğer görüş ayarlarda seçilebilir.',
      'swap-fee-in-cost': 'Diğer görüş ayarlarda seçilebilir.',
      'swap-fee-in-sale': 'Diğer görüş ayarlarda seçilebilir.',
      'wallet-left-out': 'İşlemlerinin tablonuzda olup olmadığına bakın.',
    } satisfies Record<AdvisedWay, string>)[p.way],

  /* balance check --------------------------------------------------------------- */
  'balance.stated': (p, f) =>
    p.closed
      ? `“${p.wallet}” için kapatıldı dediniz: ${f.date(p.date)} tarihinde içinde ${p.stated.asset} yoktu. Hesaplanan: ${f.amount(p.calculated)}.`
      : `Belirttiğinize göre ${f.date(p.date)} tarihinde “${p.wallet}” cüzdanında ${f.amount(p.stated)} vardı. Hesaplanan: ${f.amount(p.calculated)}.`,
  'balance.match': (p, f) => `Bakiyeler uyuşuyor (girilen değerin hassasiyetiyle, ±${f.amount(p.tolerance)}).`,
  'balance.more': (p, f) => `Gerçek bakiye ${f.amount(p.difference)} daha yüksek: verilerde muhtemelen alımlar, girişler veya ödüller eksik.`,
  'balance.less': (p, f) => `Gerçek bakiye ${f.amount(p.difference)} daha düşük: verilerde muhtemelen satışlar, çıkışlar veya ücretler eksik.`,
  'balance.fromFile': (p, f) =>
    `${p.blockchain ? `Blokzincire göre (“${p.file}” okuması)` : `“${p.file}” dosyasına göre`} ${f.date(p.date)} tarihinde “${p.wallet}” cüzdanında ${f.amount(p.stated)} vardı. Hesaplanan: ${f.amount(p.calculated)}.`,
  'balance.fileMatch': (p, f) => `Bakiyeler uyuşuyor (±${f.amount(p.tolerance)}): o tarihe kadar hiçbir şey eksik değil, hiçbir şey iki kez sayılmıyor.`,
  'balance.fileMore': (p, f) =>
    `${p.blockchain ? 'Blokzincire' : 'Borsaya'} göre ${f.amount(p.difference)} daha fazla: verilerde alımlar, girişler veya ödüller eksik ya da bir satış veya çıkış iki kez sayılıyor.`,
  'balance.fileLess': (p, f) =>
    `${p.blockchain ? 'Blokzincire' : 'Borsaya'} göre ${f.amount(p.difference)} daha az: verilerde satışlar, çıkışlar veya ücretler eksik ya da bir alım veya giriş iki kez sayılıyor.`,
  'balance.since': (p, f) => `Fark ${f.date(p.date)} dolaylarında başlıyor.`,
  'impact.balanceMore': (p, f) =>
    `Gelen coinler eksik${p.value === null ? '' : ` (değeri yaklaşık ${f.eur(p.value)})`}: ödülse gelirdir; alım veya başka yerden gelen kendi coinlerinizse sonraki satışların kazancını değiştirir.`,
  'impact.balanceLess': (p, f) =>
    `Çıkan coinler eksik${p.value === null ? '' : ` (değeri yaklaşık ${f.eur(p.value)})`}: bir yıl veya daha kısa süre elde tutulan coinlerin satışı vergiye tabidir, ücret olarak ödenen coinler de satılmış sayılır; kendi cüzdanınıza taşıma vergiyi değiştirmez.`,

  /* thresholds & report ----------------------------------------------------- */
  'threshold.below': (p, f) => `${f.eur(p.amount)}, muafiyet sınırının (Freigrenze, ${f.eur(p.limit)}) altında → tamamen vergisiz (bu türden başka geliriniz yoksa).`,
  'threshold.above': (p, f) =>
    `${f.eur(p.amount)}, muafiyet sınırına (Freigrenze, ${f.eur(p.limit)}) ulaşıyor → tutarın tamamı vergiye tabi (bu bir sınırdır, istisna tutarı değildir).`,
  'threshold.loss': (p, f) => `Net sonuç ${f.eur(p.amount)}: vergiye tabi kazanç yok. Sınırın (${f.eur(p.limit)}) burada önemi yok.`,
  'threshold.servicesLoss': (p, f) =>
    `Masraflar gelirden ${f.eur(p.loss)} fazla: vergiye tabi bir şey yok. Bu zarar başka gelirleri azaltmaz; yalnızca önceki yılın veya sonraki yılların bu türden gelirlerinden düşülür (§ 22 Nr. 3 Satz 3, 4 EStG). Devri burada hesaplanmaz.`,
  'threshold.none': (p, f) => `Bu türden gelir yok (${f.eur(p.amount)}); sınır ${f.eur(p.limit)}.`,
  'report.income.lossOfOtherYear': (p, f) =>
    `Hesaplanmadı: Başka bir yılda bu tür gelirlerin giderleri gelirden yüksekti. Bu zarar, burada vergiye tabi olan ${f.eur(p.taxable)} tutarını en fazla ${f.eur(p.amount)} azaltabilir (§ 22 Nr. 3 Satz 4, § 10d EStG). Zararı kendi yılının beyannamesinde bildirin; vergi dairesi onu tespit eder ve burada düşer.`,
  'report.payReceived': (p, f) =>
    `${p.year} yılında coin olarak ${p.count} ödeme alındı: ${[p.wage !== '0' ? `maaş ${f.eur(p.wage)}` : '', p.business !== '0' ? `işletme geliri ${f.eur(p.business)}` : ''].filter(Boolean).join(', ') || f.eur('0')}.`,
  'report.payElsewhere': () =>
    "Bu gelir başka yerde beyan edilir (maaş Anlage N’de, işletme geliri işletmenin hesaplarında) ve bu raporun hiçbir toplamında yer almaz. Bu değerler coinlerin maliyetidir.",
  'report.sales.count': (p) => `${p.year} yılında ${p.disposals} elden çıkarma; bunların ${p.taxable} tanesinde bir yıl veya daha kısa süre elde tutulan birimler var.`,
  'report.sales.net': (p, f) =>
    `Vergiye tabi kısım: satış bedelleri ${f.eur(p.proceeds)} − alış maliyetleri ${f.eur(p.cost)} − ücretler ${f.eur(p.fees)}. Kazançlar ${f.eur(p.gains)}, zararlar ${f.eur(p.losses)} → net ${f.eur(p.net)}.`,
  'report.sales.taxFree': (p, f) => `Sayılmayan: bir yıldan uzun süre elde tutulan birimlerde ${f.eur(p.gain)} kazanç (satış bedelleri ${f.eur(p.proceeds)}).`,
  'report.sales.neverBought': (p, f) =>
    `Bu da sayılmaz: bir yıl içinde satılan airdrop coinlerinden ${f.eur(p.gain)} kazanç (satış bedelleri ${f.eur(p.proceeds)}). Bunlar satın alınmadı; ayarınıza göre satışları vergiye tabi değildir.`,
  'report.sales.lossCarry': (p, f) =>
    `Zararı (${f.eur(p.loss)}) beyan edin: önceki yılın özel satış kazançlarından mahsup edilebilir veya sonraki yıllara devredilebilir.`,
  'report.sales.other': (p, f) => `Bu yıl için girdiğiniz diğer özel satışlar (altın, döviz, gayrimenkul, …): ${f.eur(p.other)}.`,
  'report.sales.total': (p, f) => `Yılın tüm özel satışları birbirinden mahsup edilir: kripto ${f.eur(p.crypto)} + diğer ${f.eur(p.other)} = ${f.eur(p.total)}.`,

  /* loss carry-over ---------------------------------------------------------- */
  'losses.official': (p, f) =>
    `Finanzamt bildiriminize göre 31.12.${p.year} itibarıyla kalan devreden zarar (Verlustvortrag): ${f.eur(p.amount)} (hesaplanan ${f.eur(p.computed)} yerine bu kullanılır).`,
  'losses.noticeDiffers': (p, f) =>
    `Vergi dairesinin bildirimi 31.12.${p.year} itibarıyla kalan zararı ${f.eur(p.amount)} olarak gösteriyor, hesaplanan ise ${f.eur(p.computed)}. ${p.year + 1} yılından itibaren bildirim geçerlidir. Bildirim doğruysa ${p.year} yılının veya öncesinin verilerinde bir şey eksik ya da farklıdır.`,
  'losses.forwardUsed': (p, f) =>
    `Önceki yıllardan devreden zarar: ${f.eur(p.available)}. Bunun ${f.eur(p.used)} kadarı bu yılın vergiye tabi kazancından (${f.eur(p.gain)}) mahsup edilir.`,
  'losses.forwardBelowLimit': (p, f) => `Devreden zarar (${f.eur(p.available)}) kullanılmaz: bu yılın kazancı muafiyet sınırının altında, yani zaten vergisiz.`,
  'losses.forwardKept': (p, f) => `Devreden zarar (${f.eur(p.available)}) kullanılabilir olarak kalır: bu yıl kazanç yok.`,
  'losses.carriedBackIn': (p, f) =>
    `${p.fromYear} zararının ${f.eur(p.amount)} kadarı bu yıla geri taşınır ve vergiye tabi kazancı azaltır (Finanzamt bu yılın vergi tahakkukunu değiştirir).`,
  'losses.carriedBackOut': (p, f) =>
    `Bu yılın zararının (${f.eur(p.loss)}) ${f.eur(p.amount)} kadarı ${p.toYear} yılına geri taşınır ve oradaki vergiye tabi özel satış kazancından mahsup edilir.`,
  'losses.partialWaiver': (p) =>
    `2021 ve öncesinin zararlarında geri taşıma, başvuruda belirtilen bir tutarla da sınırlanabiliyordu; örneğin ${p.toYear} yılının geliri zaten temel muafiyetin altındaysa. Bu hesaplama yalnızca tamamını veya hiçbirini bilir; bu, yalnızca bu yılların kararları hâlâ açıksa önemlidir.`,
  'losses.noCarryBack': (p) =>
    `Geri taşınacak bir şey yok: ${p.toYear} yılında vergiye tabi özel satış kazancı bulunmuyor (muafiyet sınırının altındaki kazanç zaten vergisizdir).`,
  'losses.noCarryBackNoData': (p) =>
    `Burada ${p.toYear} yılı için veri yok, bu yüzden hiçbir şey geri taşınmaz. ${p.toYear} yılında vergiye tabi özel satış kazancınız olduysa Finanzamt zararı önce oradan mahsup eder.`,
  'losses.waived': (p) =>
    `Zararın ${p.toYear} yılına geri taşınmasından (Verlustrücktrag) vazgeçtiniz (§ 10d Abs. 1 Satz 6 EStG): zararın tamamı sonraki yıllara devredilir.`,
  'losses.namedByNotice': (p, f) =>
    `${p.name ? `${p.name}: ` : ''}Finanzamt bildirimi, 31.12.${p.year} itibarıyla bu zarardan hâlâ ${f.eur(p.amount)} kaldığını gösteriyor. Demek ki bu kısım ${p.toYear} yılına geri taşınmadı: bir zarar yalnızca bir kez sayılır.`,
  'losses.backToSpouse': (p, f) =>
    `Bu yılın zararının ${f.eur(p.amount)} kadarı ${p.toYear} yılına geri taşınır ve orada ${p.spouse} için hesaplanan kazançtan düşülür.`,
  'losses.remaining': (p, f) => `31.12.${p.year} itibarıyla kalan devreden zarar: ${f.eur(p.remaining)}. Finanzamt bunu ayrı bir bildirimle tespit eder.`,
  'losses.taxable': (p, f) =>
    `Vergiye tabi özel satış geliri: ${f.eur(p.before)} − önceki yıllardan devreden zarar ${f.eur(p.used)} − sonraki yıldan geri taşınan zarar ${f.eur(p.back)}${p.spouse ? ` − eşin zararları ${f.eur(p.spouse)}` : ''} = ${f.eur(p.taxable)}.`,
  'losses.estimate': () =>
    'Zarar mahsupları, burada hesaplanan yıllardan ve girdiklerinizden tahmin edilir; diğer özel satışlar yalnızca girdiğiniz yerde hesaba katılır. Resmî rakamları Finanzamt belirler; bildiriminde farklı bir kalan zarar yazıyorsa onu girin.',
  'losses.limit': () =>
    '1 milyon € üzerindeki tutarlarda § 10d EStG sınırları geçerlidir (geri taşıma üst sınırı, asgari vergileme); bu araç onları uygulamaz.',
  'joint.ownLimit': (p, f) => {
    const what = p.kind === 'sales' ? 'özel satışlar' : 'diğer gelirler';
    if (p.outcome === 'none') return `${p.name}: ${what} yok.`;
    if (p.outcome === 'loss') return `${p.name}: ${what} ${f.eur(p.amount)}, zarar.`;
    return p.outcome === 'below'
      ? `${p.name}: ${what} ${f.eur(p.amount)}, kendi muafiyet sınırının (${f.eur(p.limit)}) altında → vergisiz.`
      : `${p.name}: ${what} ${f.eur(p.amount)}, kendi muafiyet sınırına (${f.eur(p.limit)}) ulaşıyor → tamamı vergiye tabi.`;
  },
  'joint.limitNotShared': (p, f) => `Eşlerin her birinin kendi sınırı vardır (${f.eur(p.limit)}); birinin kullanmadığı kısım diğerine geçmez.`,
  'joint.spouseLoss': (p, f) => `Mahsup: ${p.spouse} için bu yılın zararının ${f.eur(p.amount)} kadarı, ${p.name} için hesaplanan kazançtan düşülür.`,
  'joint.spouseLossNoUse': (p) =>
    `Burada ${p.spouse} için hesaplanan zarar mahsup edilmez: ${p.name} için kazanç sınırın altında ve vergisizdir, bu yüzden ona zarar harcanmaz.`,
  'joint.ownForward': (p, f) => `${p.name}: önceki yıllardan devreden kendi zararlarının ${f.eur(p.amount)} kadarı mahsup edilir.`,
  'joint.spouseForward': (p, f) => `Mahsup: ${p.spouse} için önceki yıllardan devreden zararların ${f.eur(p.amount)} kadarı, ${p.name} için geriye kalan kazançtan düşülür.`,
  'joint.ownBack': (p, f) => `${p.name}: ${p.fromYear} yılındaki kendi zararının ${f.eur(p.amount)} kadarı bu yıla geri taşınır.`,
  'joint.spouseBack': (p, f) => `Mahsup: ${p.spouse} için ${p.fromYear} zararının ${f.eur(p.amount)} kadarı bu yıla geri taşınır ve ${p.name} için hesaplanan kazançtan düşülür.`,
  'joint.total': (p, f) => `Birlikte vergiye tabi: ${p.nameA} ${f.eur(p.a)} + ${p.nameB} ${f.eur(p.b)} = ${f.eur(p.total)}.`,
  'joint.remaining': (p, f) => `${p.name}: 31.12.${p.year} itibarıyla devreden zarar ${f.eur(p.amount)}. Finanzamt bunu her eş için ayrı tespit eder.`,
  'joint.restDivided': () =>
    'Her iki eşin de zararı vardı ve bunun bir kısmı kaldı. Bu hesaplama her adımda önce kişinin kendi zararlarını, sonra diğer eşinkini kullanır. Kalanın iki eş arasında nasıl bölüneceğine Finanzamt karar verir: geçerli olan, onun zarar tespit bildirimlerindeki (Verlustfeststellungsbescheid) tutarlardır.',
  'joint.capitalOwn': (p, f) =>
    p.other === '0'
      ? `${p.name}: sermaye geliri ${f.eur(p.total)}.`
      : `${p.name}: sermaye geliri, verilerden ${f.eur(p.crypto)} ve elle girilen ${f.eur(p.other)} = ${f.eur(p.total)}.`,
  'joint.allowance': (p, f) =>
    `Eşlerin ortak tasarruf istisnası (Sparer-Pauschbetrag, ${f.eur(p.limit)}): yarısı birinin, yarısı diğerinindir, kullanılmayan kısım öbür eşe geçer. İndirilen: ${p.nameA} için ${f.eur(p.a)}, ${p.nameB} için ${f.eur(p.b)}.`,
  'joint.allowanceElsewhere': (p, f) =>
    `Bankalar eşlerin ortak tasarruf istisnasının bir kısmını burada girilmeyen gelirler için zaten kullandı (${p.nameA}: ${f.eur(p.a)}, ${p.nameB}: ${f.eur(p.b)}): geriye ${f.eur(p.left)} kalıyor.`,
  'joint.capitalLoss': (p, f) => `Mahsup: ${p.spouse} için bu yılın zararının ${f.eur(p.amount)} kadarı, ${p.name} için istisnadan sonra kalan sermaye gelirinden düşülür.`,
  'joint.capitalLossBefore': (p) => `Burada ${p.spouse} için hesaplanan zarar diğer eşin sermaye gelirinden mahsup edilmez: yasa buna ancak ${p.from} yılından itibaren izin verir.`,
  'joint.capitalForwardOwn': (p, f) =>
    `Varsayım: ${p.spouse} için önceki yıllardan devreden zararlar (${f.eur(p.amount)}) yalnızca aynı eşin sonraki sermaye gelirini azaltır; yasa, eşler arasındaki mahsubu yalnızca o yılın zararları için öngörür.`,
  'joint.kapEach': () => 'Eşlerin her biri, kendi raporundaki satırlarla kendi Anlage KAP formunu verir. İkisi arasındaki mahsubu Finanzamt yapar.',
  'joint.kapAllowance': (p, f) =>
    `Diğer eşin (${p.spouse}) beyan edeceği sermaye geliri yoksa ve Anlage KAP vermezse, ${p.name} için verilen Anlage KAP’ın ${p.line}. satırına bankaların ikiniz için istisnadan kullandığı tutar yazılır: ${f.eur(p.amount)}.`,
  'joint.notCalculated': (p) =>
    p.code === 'services-loss'
      ? `Hesaplanmadı (${p.name}): Başka bir yılda hizmet gelirlerinin giderleri bu gelirlerden yüksekti. Bu zarar, buradaki aynı türden vergiye tabi geliri azaltabilir (§ 22 Nr. 3 Satz 4, § 10d EStG); tutar kişinin kendi raporunda yazar.`
      : `Hesaplanmadı (${p.name}): Sermaye gelirinde, hissenin kendisi olabilecek token’lardan gelen bir zarar var. Öyleyse zarar yalnızca hisse kazançlarından düşülebilir (§ 20 Abs. 6 Satz 4 EStG) ve vergiye tabi tutar daha yüksek olurdu; hangi token’lar olduğu kişinin kendi raporunda yazar.`,
  'joint.oneForm': (p) =>
    `İkisi için tek bir Anlage SO: ilk sütun (Person A) ${p.nameA}, ikinci sütun (Person B) ${p.nameB}. Beyannamede Person A, ana formda ilk yazılan kişidir.`,
  'joint.formSum': (p, f) => `Bu satırda ikisi için tek bir alan var: ${p.nameA} ${f.eur(p.a)} + ${p.nameB} ${f.eur(p.b)} = ${f.eur(p.total)}.`,
  'joint.salesYes': (p, f) =>
    `${p.line}. satırda, böyle satışları olan herkesin sütununda (${p.names}) “Ja” (1) yanıtını verin; ${p.description}. satıra örneğin “Kryptowerte laut Anlage” yazın.${p.dates ? ` ${p.dates.line}. satıra birer tarih girilir: ikisinin en erken edinme tarihi (${f.date(p.dates.first)}) ve son satış tarihi (${f.date(p.dates.last)}).` : ''}`,
  'joint.attribution': (p) => `${p.line}. satır, ${p.gainLine}. satırdaki sonucun kime ait olduğunu gösterir; iki sütunun toplamı o satırı verir.`,
  'joint.attributionBoth': (p) =>
    `${p.line}. satır, ${p.gainLine}. ve ${p.otherLine}. satırlardaki sonuçların kime ait olduğunu gösterir; iki sütunun toplamı onları verir.`,
  'joint.noAmountsPerCoin': (p) =>
    `${p.name} için alınan rakamlar, bu formun istediği coin ve platform başına tutarları içermeden önce alınmış. Yeniden alın; o zamana kadar kripto satışları burada tek bir toplam olarak durur.`,
  'joint.waived': (p) => `${p.name}, zararın ${p.toYear} yılına geri taşınmasından vazgeçiyor: ${p.line}. satırda kendi sütununa 1 yazın.`,
  'report.income.entered': (p, f) =>
    `Bu yıl için girdikleriniz: bu türden diğer gelir ${f.eur(p.other)}, masraflar ${f.eur(p.costs)}.`,
  'report.income.net': (p, f) =>
    `Masraflar düşüldükten sonra kalan sayılır: kripto ${f.eur(p.crypto)} + diğer ${f.eur(p.other)} − masraflar ${f.eur(p.costs)} = ${f.eur(p.net)}.`,
  'report.income.count': (p, f) => `${p.year} yılında ${p.count} gelir işlemi, toplam ${f.eur(p.total)}.`,

  /* capital income (§ 20) ------------------------------------------------------- */
  'capital.derivatives': (p, f) =>
    `${p.year} yılında ${p.count} türev işlem sonucu: kârlar ${f.eur(p.gains)} − zararlar ${f.eur(p.losses)} − ücretler ${f.eur(p.fees)} = ${f.eur(p.net)}.`,
  'capital.noWithholding': () =>
    "Varsayım: platform yurt dışında ve Almanya’da vergi kesmedi, bu yüzden gelirin beyannamede (Anlage KAP) beyan edilmesi gerekir. Bir Alman bankası veya aracı kurumu vergi kestiyse onun yerine vergi belgesini (Steuerbescheinigung) kullanın.",
  'capital.lossCapRepealed': (p) =>
    `${p.year} yılı için yasa, vadeli işlem zararlarını başlangıçta yılda 20.000 € ile sınırlıyor ve yalnızca vadeli işlem kazançlarından mahsup ettiriyordu. Jahressteuergesetz 2024, henüz kesinleşmemiş tüm durumlar için bu sınırı kaldırdı, bu yüzden burada uygulanmaz. ${p.year} tahakkukunuz zaten kesinleştiyse ve sınırı uyguladıysa Finanzamt rakamları geçerlidir.`,
  'capital.other': (p, f) => `Bu yıl için girdiğiniz diğer sermaye geliri (banka faizi, temettü, fonlar, hisseler, …): ${f.eur(p.other)}.`,
  'capital.otherLoss': () =>
    'Bu zararın tüm sermaye gelirlerinden düşülebildiği varsayılır. Hisse zararı için bu geçerli değildir: yalnızca hisse kazançlarından düşülebilir (§ 20 Abs. 6 Satz 4 EStG). İçinde böyle bir zarar varsa vergiye tabi tutar daha yüksektir.',
  'capital.total': (p, f) => `Yılın tüm sermaye gelirleri birbirinden mahsup edilir: kripto ${f.eur(p.crypto)} + diğer ${f.eur(p.other)} = ${f.eur(p.total)}.`,
  'capital.noOther': () =>
    'Bu yıl için başka sermaye geliri girilmedi. Faiz, temettü ve fon ya da hisse kazançları aynı tasarruf istisnasını ve aynı zarar mahsubunu paylaşır; bu tahmin yalnızca burada girileni içerir.',
  'capital.allowanceElsewhere': (p, f) =>
    `Bankalar ${f.eur(p.limit)} tutarındaki tasarruf istisnasının (Sparer-Pauschbetrag) ${f.eur(p.elsewhere)} kadarını burada girilmeyen gelirler için zaten kullandı: geriye ${f.eur(p.left)} kalıyor.`,
  'capital.allowance': (p, f) =>
    `Tasarruf istisnası (Sparer-Pauschbetrag) ${f.eur(p.limit)}: bunun ${f.eur(p.used)} kadarı indirildi, ${f.eur(p.rest)} kaldı. Gerçek giderler indirilemez.`,
  'capital.loss': (p, f) =>
    `Sermaye zararı ${f.eur(p.loss)}: başka gelir türlerinden mahsup edilemez ve geri taşınamaz, yalnızca sonraki yılların sermaye gelirini azaltmak için ileriye devredilir. Finanzamt kayda geçirsin diye beyan edin.`,
  'capital.forwardUsed': (p, f) =>
    `Önceki yıllardan devreden sermaye zararı: ${f.eur(p.available)}. Bunun ${f.eur(p.used)} kadarı bu yılın gelirinden mahsup edilir (tasarruf istisnasından önce).`,
  'capital.forwardKept': (p, f) => `Devreden sermaye zararı (${f.eur(p.available)}) kullanılabilir olarak kalır: bu yıl pozitif sermaye geliri yok.`,
  'capital.taxable': (p, f) => `Vergiye tabi sermaye geliri: ${f.eur(p.taxable)}.`,
  'capital.tax': (p, f) =>
    `Tahminî sabit oranlı vergi (Abgeltungsteuer): ${f.eur(p.taxable)} üzerinden 25 % ve bu verginin 5,5 % kadarı dayanışma vergisi = ${f.eur(p.tax)} (kilise vergisi hariç). Kişisel vergi oranınız daha düşükse Finanzamt, başvurunuz üzerine onu uygular (Günstigerprüfung).`,
  'capital.cryptoSales': (p, f) =>
    `Yeni varlıklardan ${p.count} elden çıkarma (planlanan reform, tasarı): kazançlar ${f.eur(p.gains)} − zararlar ${f.eur(p.losses)} = ${f.eur(p.net)} (satış giderleri ${f.eur(p.fees)} zaten düşüldü).`,
  'capital.securitySales': (p, f) =>
    `Token biçimindeki hisse senetleri ve ETF’lerden ${p.count} satış: kazançlar ${f.eur(p.gains)} − zararlar ${f.eur(p.losses)} = ${f.eur(p.net)} (satış giderleri ${f.eur(p.fees)} zaten düşüldü).`,
  'capital.shareLosses': (p, f) =>
    `Bu token’ların ne olduğunu kontrol edin (${p.assets}): ${f.eur(p.loss)} tutarındaki zararları burada tüm sermaye gelirlerinden düşülür. Bu, sertifikalar ve fiyata bağlı sözleşmeler için geçerlidir. Token hissenin kendisiyse zararı yalnızca hisse kazançlarından düşülebilir (§ 20 Abs. 6 Satz 4 EStG) ve hisse zararları dışındaki zararların satırına yazılmaz. Bu hesaplanmadı: Vergiye tabi tutar daha yüksek olurdu. Token’ın ne olduğu, ihraççının koşullarında yazar.`,
  'capital.shareLossesCarried': (p, f) =>
    `Düşülen geçmiş yıl zararlarında (${f.eur(p.used)}), menkul kıymet saydığınız token’lardan gelen bir zarar var. Bunlar hissenin kendisiyse zarar yalnızca hisse kazançlarından düşülebilir (§ 20 Abs. 6 Satz 4 EStG): Bu hesaplanmadı, vergiye tabi tutar daha yüksek olurdu.`,
  'capital.cryptoIncome': (p, f) => `Sermaye geliri olarak ${p.count} staking/borç verme ödülü (planlanan reform, tasarı): ${f.eur(p.total)}.`,
  'capital.remaining': (p, f) => `31.12.${p.year} itibarıyla kalan devreden sermaye zararı: ${f.eur(p.remaining)}.`,
  'capital.estimate': () => 'Zarar mahsupları, burada hesaplanan yıllardan ve girdiklerinizden tahmin edilir. Resmî rakamları Finanzamt belirler.',
  'form.provisionalKap': (p) =>
    `${p.year} yılının Anlage KAP formu henüz doğrulanmadı; satır numaraları ${p.basedOn} formundan alındı. Vermeden önce kontrol edin.`,
  'kap.foreignGains': (p, f) =>
    `Ücretleri düşüldükten sonra kârlı olan türev işlem sonuçlarının toplamı: ${f.eur(p.gains)}. Bu formda vadeli işlem zararları burada mahsup edilmez, yalnızca ${p.lossLine}. satırda beyan edilir.`,
  'kap.foreignNet': (p, f) =>
    `Kârlar ${f.eur(p.gains)} − zararlar ${f.eur(p.losses)} (her türev işlem sonucu ve her satış, ücretleri düşülerek) = ${f.eur(p.net)}. Negatif sonucu eksi işaretiyle yazın.`,
  'kap.foreignIncomeWhy': () =>
    "Yurt dışındaki bir platformdan gelen ve Almanya’da vergisi kesilmemiş sermaye geliri, “Kapitalerträge, die nicht dem inländischen Steuerabzug unterlegen haben” bölümüne yurt dışı geliri olarak yazılır.",
  'kap.allowanceLine': (p) =>
    'Bu satır, beyan etmediğiniz gelirler için bankaların tasarruf istisnanızdan zaten ne kadar kullandığını sorar (Freistellungsaufträge); yoksa “0”. Finanzamt o zaman istisnanın kalanını indirir.' +
    (p.orJoint ? ' Ortak beyannamede yalnızca biriniz Anlage KAP veriyorsa, buraya ikinizin tutarları birlikte yazılır.' : ''),
  'kap.allowanceOverOne': (p, f) =>
    `Bu, bir kişinin istisnasından fazla; bu yüzden ${f.eur(p.limit)} alındı. Daha fazlası yalnızca eşlerin ortak Freistellungsauftrag talimatıyla, ortak beyannamede mümkündür.`,
  'kap.allowanceEach': (p) => `Diğer eşin (${p.spouse}) de beyan edeceği sermaye geliri var: onun bankalarının kullandığı tutar buraya değil, onun Anlage KAP formuna yazılır.`,
  'kap.allowanceBoth': (p, f) =>
    `Verilerde diğer eşin (${p.spouse}) beyan edeceği bir sermaye geliri görünmüyor. Ortak beyannamede yalnızca ${p.name} için Anlage KAP verilirse, bu satıra bankaların ikiniz için kullandığı tutar yazılır: ${f.eur(p.mine)} (${p.name}) ve ${f.eur(p.theirs)} (${p.spouse}), toplam ${f.eur(p.total)}. İkiniz de Anlage KAP verirseniz herkes kendi tutarını yazar.`,
  'kap.allowanceEntered': (p, f) => `Girdiğiniz tutar: ${f.eur(p.elsewhere)}.`,
  'kap.allowanceAssumed': () =>
    'Burada bir şey girilmedi, bu yüzden 0 varsayıldı. Bir bankaya Freistellungsauftrag verdiyseniz kullandığı tutar yıllık vergi belgesinde (Jahressteuerbescheinigung) yazar: onu girin, yoksa tahmini vergi olduğundan düşük çıkar.',
  'kap.favourableTest': (p) =>
    `Kişisel gelir vergisi oranınız 25 % altındaysa ${p.line}. satırda Günstigerprüfung için başvurun: daha düşükse Finanzamt sermaye gelirini kişisel oranınızla vergilendirir.` +
    (p.allowance ? ` Bunun için bütün sermaye geliri beyan edilir ve ${p.allowance}. satır boş kalır.` : ''),
  'kap.derivativeGains': (p) => `${p.line}. satırdakiyle aynı tutar: vadeli işlem (Termingeschäfte) kârlarından oluşur.`,
  'kap.derivativeLosses': (p, f) =>
    `Ücretleri düşüldükten sonra zararlı olan türev işlem sonuçlarının toplamı: ${f.eur(p.losses)}. ${p.line}. satırda değil, yalnızca burada beyan edilir. Bu satır için basılı 20.000 € sınırı artık geçerli değildir (Jahressteuergesetz 2024 ile tüm açık durumlar için kaldırıldı).`,
  'kap.reformDraft': () =>
    'Ancak planlanan reforma göre (tasarı, yasa değil) sermaye geliri sayılan kripto kazançları ve ödülleri de içerir: bunlar için henüz form satırı yok. Platform Almanya’daysa bunun yerine yurt içi satırı (“Inländische Kapitalerträge”) geçerlidir.',
  'kap.containedLosses': (p, f) => `${p.line}. satırın içindeki zararlar: ${f.eur(p.losses)} (ücretleri düşüldükten sonra zararlı olan türev işlem sonuçları ve satışlar).`,
  'kap.securityNet': (p, f) => `Buna token biçimindeki hisse ve ETF satışları eklenir, kazanç ve zararlar mahsup edilmiş olarak: ${f.eur(p.net)}.`,
  'kap.securityLossesUnverified': (p, f) =>
    `Bu tutar, o satışlardan ${f.eur(p.losses)} zarar içerir. Formda, yurt dışı gelirinin içindeki zararlar için bir satır vardır (2025: 22. satır); ${p.year} yılındaki numarası doğrulanmadı, formdan bakın.`,
  'form.provisional': (p) => `${p.year} formu henüz doğrulanmadı; satır numaraları ${p.basedOn} formundan alındı. Vermeden önce kontrol edin.`,
  'form.incomeTotal': (p, f) => `${p.count} gelir işleminin euro değerlerinin toplamı: ${f.eur(p.total)}.`,
  'form.servicesYes': (p) => `Ayrıca ${p.line}. satırda “Ja” (1) yanıtını verin.`,
  'form.servicesCosts': (p) =>
    `Bu gelirin masrafları (donanım, elektrik, yazılım) ${p.costs}. satıra, geriye kalan gelir ${p.result}. satıra yazılır.`,
  'form.servicesCryptoCosts': (p) => `Bu gelirin masrafları (donanım, elektrik, yazılım) ${p.line}. satıra yazılır.`,
  'form.servicesCostsShared': (p) =>
    `Bu türden tüm gelirlerin masrafları için tek bir tutar girdiniz. Tamamı burada yer alır; diğer gelirlerinize ait kısmı ${p.line}. satır yerine ${p.otherLine}. satıra yazın. Sonuç değişmez.`,
  'form.servicesEntered': () =>
    'Sizin girdiğiniz tutar; içe aktarılan verilerden değil.',
  'form.servicesSum': () =>
    'Üstündeki satırların toplamı.',
  'form.servicesResult': (p) =>
    `${p.total}. satır eksi ${p.costs}. satırdaki masraflar.`,
  'form.proceeds': (p, f) => `${p.count} elden çıkarmanın vergiye tabi kısımlarındaki satış bedellerinin toplamı: ${f.eur(p.value)}.`,
  'form.cost': (p, f) => `${p.count} elden çıkarmanın vergiye tabi kısımlarındaki alış maliyetlerinin toplamı: ${f.eur(p.value)}.`,
  'form.fees': (p, f) => `${p.count} elden çıkarmanın vergiye tabi kısımlarındaki satış ücretlerinin toplamı: ${f.eur(p.value)}.`,
  'form.gain': (p, f) => `Bu bölümdeki vergiye tabi elden çıkarmaların net kazancı/zararı: ${f.eur(p.value)}.`,
  'form.openShort': (p, f) =>
    `Satış bedelleri ve maliyetler, henüz geri alınmamış ${p.count} açığa satışı da içerir (${f.eur(p.proceeds)}): şimdilik alış maliyeti yerine satış bedeli yazılır, yani sonuç 0 € olur. Coinler yerine konduğunda bu yılın yeniden hesaplanması ve düzeltilmesi gerekir.`,
  'form.salesYes': (p, f) =>
    `${p.line}. satırda “Ja” (1) yanıtını verin; ${p.description}. satıra örneğin “Kryptowerte laut Anlage” yazın. ${p.dates}. satıra birer tarih girilir: ${p.count === 1 ? `edinme ${f.date(p.firstAcquired)}, satış ${f.date(p.lastSold)}` : `${p.count} elden çıkarma için form ayrı bir liste ister, bu yüzden en erken edinme tarihini (${f.date(p.firstAcquired)}) ve son satış tarihini (${f.date(p.lastSold)}) yazın; tüm tarihler listede yer alır`}.`,
  'form.foreignMoney': (p, f) =>
    `Döviz kripto varlık değildir; kendi satırları vardır (“Andere Wirtschaftsgüter”). ${p.description}. satıra örneğin “Fremdwährung${p.assets ? ` ${p.assets}` : ''} laut Anlage” yazın. ${p.dates}. satıra birer tarih girilir: ${p.count === 1 ? '' : 'en erken edinme ve son satış, '}${f.date(p.firstAcquired)} ve ${f.date(p.lastSold)}.`,
  'form.foreignMoneyDates': (p, f) =>
    `Döviz kripto varlık değildir; kendi satırları vardır (“Andere Wirtschaftsgüter”). ${p.description}. satıra örneğin “Fremdwährung${p.assets ? ` ${p.assets}` : ''} laut Anlage”, ${p.acquired}. satıra ${p.count === 1 ? '' : 'en erken '}edinme tarihini (${f.date(p.firstAcquired)}), ${p.sold}. satıra ${p.count === 1 ? '' : 'son '}satış tarihini (${f.date(p.lastSold)}) yazın.`,
  'form.perCoin': (p) =>
    `Form, her coin ve platform için ayrı bir kayıt ister: ${p.coin}. satıra coinin adı, ${p.platform}. satıra platform, ayrıca 0 olanlar dahil her tutar yazılır. Kendi cüzdanınızdan sattıysanız (merkeziyetsiz borsa, ödeme) ${p.platform}. satıra ne yazılacağını ne form ne de Anleitung söyler: nerede sattığınızı veya “eigene Wallet” yazın.`,
  'form.afterHoldingPeriod': (p, f) =>
    Number(p.value) === 0
      ? 'Bu coinden burada bir yıldan uzun süre sonra satılan yok: 0 yazın.'
      : `Bir yıldan uzun süre elinizde tuttuğunuz kısmın satış bedelleri: ${f.eur(p.value)}. Bunlar vergisizdir ve vergiyi değiştirmez; form bunları, vergi dairesi platformların bildirdikleriyle karşılaştırabilsin diye sorar.`,
  'form.neverBought': (p, f) =>
    `Bu satırda yer almaz: bir yıl içinde satılan airdrop coinlerinden ${f.eur(p.value)}. Ayarınıza göre satışları vergiye tabi değildir, ama form burada yalnızca bir yıldan uzun süre elde tutulanları sorar.`,
  'form.onlyTaxFree': (p, f) =>
    `Formda yer almaz: bulundukları platformda yalnızca bir yıldan uzun süre sonra satılan coinlerden ${f.eur(p.value)}. Form ${p.line}. satırı yalnızca ${p.from}–${p.to}. satırlarda kayıt varsa ister. Bu satışlar eklediğiniz listededir.`,
  'form.noGainLine': (p, f) =>
    `Formda kripto satışlarının sonucu için satır yoktur: vergi dairesi sonucu girilen tutarlardan hesaplar. Bu hesaplamaya göre, tam euroya yuvarlamadan önce ${f.eur(p.value)}.`,
  'form.otherSales': (p, f) =>
    p.name === undefined
      ? `${p.line}. satır, girdiğiniz diğer özel satışların sonucunu içerir: ${f.eur(p.value)}.`
      : `${p.line}. satır, ${p.name} için girilen diğer özel satışların sonucunu içerir: ${f.eur(p.value)}.`,
  'form.otherSalesLines': (p) =>
    `Bu satışların yalnızca sonucu girildi. Neyin satıldığını, tarihleri, satış bedelini, maliyeti ve giderleri kendi belgelerinize göre ${p.from}–${p.to}. satırlara yazın: satış bedelinden maliyet ve giderler çıkınca bu sonuç kalmalıdır.${p.withMoney ? ' Tutarları aynı satırlardaki döviz tutarlarına ekleyin.' : ''}`,
  'form.otherSalesLand': () =>
    'Varsayım: bunlar altın veya mücevher gibi başka varlıklardır (“Andere Wirtschaftsgüter”). Ev, daire veya arsa ise formun “Grundstücke und grundstücksgleiche Rechte” bölümüne aittir; sonucu o zaman bu satırlara yazılmaz.',
  'form.wholeEuros': () =>
    "Forma tam euro yazılır. Girilecek tutarlar, Anleitung’un istediği gibi lehinize yuvarlanmıştır: gelirler aşağı, maliyetler ve zararlar yukarı; kazanç veya zarar, yuvarlanmış tutarların farkıdır.",
  'form.separateList': () => 'Elden çıkarmaların tek tek listesini ekleyin (form, kazancın nasıl hesaplandığının ayrı bir açıklamasını ister).',
  'form.allocation': (p) => `${p.gainLine}. satırla aynı tutar, size ait.`,
  'form.allocationBoth': (p) =>
    `${p.gainLine}. satır artı ${p.otherLine}. satır, size ait.`,
  'form.lossCarryBackOption': (p) => `Zarar otomatik olarak ${p.toYear} yılına geri taşınır. Bundan vazgeçmek için (yalnızca tamamen mümkündür) ${p.line}. satıra 1 yazın.`,
  'form.lossCarryBackWaived': (p) =>
    `Zararın geri taşınmasından vazgeçtiniz: ${p.line}. satıra 1 yazın (“… von einem Verlustrücktrag … in das Jahr ${p.toYear} abzusehen”).`,

  /* planner: exemption limit ------------------------------------------------- */
  'planner.netSoFar': (p, f) =>
    `${p.year} yılında şimdiye kadarki özel satışlar: kripto ${f.eur(p.crypto)}` +
    (Number(p.other) !== 0 ? ` + diğer ${f.eur(p.other)} = ${f.eur(p.total)}.` : ' (bir yıl veya daha kısa süre elde tutulan birimlerde kazançlar eksi zararlar).'),
  'planner.below': (p, f) =>
    `${f.eur(p.amount)}, muafiyet sınırının (${f.eur(p.limit)}) altında → yıl şimdilik vergisiz. Böyle kalması için bundan sonraki net kazançlar ${f.eur(p.headroom)} altında kalmalı.`,
  'planner.noGain': (p, f) =>
    `Şimdiye kadar vergiye tabi kazanç yok (${f.eur(p.amount)}). Önce yılın zararları mahsup edilir: ${f.eur(p.headroom)} altındaki yeni net kazançlarla yıl vergisiz kalır.`,
  'planner.reached': (p, f) =>
    `${f.eur(p.amount)}, muafiyet sınırına (${f.eur(p.limit)}) ulaşıyor → tutarın tamamı vergiye tabi. Yıl ancak net sonuç ${f.eur(p.excess)} tutarından fazla düşerse yeniden vergisiz olur (örneğin bir yıl veya daha kısa süre elde tutulan coinler zararına satılırsa).`,
  'planner.lossesSetOff': (p, f) =>
    `Bundan diğer yılların${p.spouse ? ' ve eşin' : ''} zararları mahsup edilir: ${f.eur(p.used)} zarardan sonra vergiye tabi kalan ${f.eur(p.taxable)}. Yıl sonunda kalan devreden zarar: ${f.eur(p.left)}.`,
  'planner.cliff': (p, f) =>
    `${f.eur(p.limit)} bir sınırdır, istisna tutarı değildir: net kazanç ona ulaştığında yalnızca üzerindeki kısım değil, kazancın tamamı vergilenir. Bir euro fazlası, tutarın tamamının vergisine mal olabilir.`,
  'planner.longTermIgnored': () => 'Bir yıldan uzun süre elde tutulan coinlerin kazancı vergisizdir ve sınıra sayılmaz.',
  'planner.carryForwardAfter': () =>
    'Önceki yıllardan devreden zarar, sınırın altında yer açmaz: yalnızca sınır denetiminden sonra vergiye tabi kalan bir kazançtan mahsup edilir.',
  'planner.otherSales': () => 'Yılın diğer özel satışları (altın, döviz, gayrimenkul, …) aynı sınıra sayılır; bu yıl için hiçbiri girilmedi.',
  'planner.crossesLimit': (p, f) =>
    `Bu satış, yılın net sonucunu ${f.eur(p.before)} → ${f.eur(p.after)} yükseltir: sınıra (${f.eur(p.limit)}) ulaşılır, bu yüzden yalnızca sınırın üzerindeki kısım değil, tamamı (${f.eur(p.after)}) vergiye tabi olur.`,
  'planner.dropsBelowLimit': (p, f) => `Bu satış, yılın net sonucunu ${f.eur(p.before)} → ${f.eur(p.after)} düşürür: sınırın (${f.eur(p.limit)}) altına iner, yıl vergisiz olur.`,
  'planner.staysBelow': (p, f) =>
    `Yılın net sonucu (${f.eur(p.after)}) sınırın (${f.eur(p.limit)}) altında kalır → hâlâ vergisiz; bundan sonraki net kazançlar ${f.eur(p.headroom)} altında kalmalı.`,
  'planner.staysAbove': (p, f) =>
    `Yılın net sonucu (${f.eur(p.before)}) zaten sınırda (${f.eur(p.limit)}) veya üzerindeydi; bu satışla ${f.eur(p.after)} olur ve tamamı vergiye tabidir.`,

  /* sale simulator ------------------------------------------------------------- */
  'simulation.hypothetical': (p, f) =>
    `Deneme: ${f.date(p.date)} tarihinde ${f.amount(p.amount)} satılırsa, birim fiyat ${f.price(p.unitPrice)}, satış bedeli ${f.eur(p.proceeds)}${p.fee === null ? '' : `, ücret ${f.eur(p.fee)}`}. Hiçbir şey kaydedilmez; verileriniz değişmez.`,
  'simulation.priceMarket': (p) =>
    `Fiyat: ${p.pair}, ${PRICE_METHODS[p.method] ?? p.method}, kaynak ${p.provider} (${priceMoment(p.at)}). Bilinen son fiyattır; satış günündeki fiyat farklı olur.`,
  'simulation.priceEntered': () => 'Fiyatı siz girdiniz.',
  'simulation.broughtBack': (p, f) =>
    `${f.amount(p.amount)} şu yerde duruyor: “${p.place}”. Satılmadan önce “${p.wallet}” cüzdanına geri dönmeleri gerekir; alış tarihleri ve maliyetleri değişmez. “${p.wallet}” daha sonra önce en eski birimlerini satar.`,
  'simulation.wallet': (p) => `Satışın yapıldığı cüzdan: “${p.wallet}”.`,
  'simulation.walletsAuto': (p) => `Cüzdan seçilmedi: satış şu cüzdanlardan yapıldı: ${p.wallets}, önce en büyük varlıktan.`,
  'simulation.pooled': () => 'Ortak maliyet havuzu (ayar): hangi cüzdandan satarsanız satın, önce tüm cüzdanların en eski birimleri satılır.',
  'simulation.year': (p, f) => `Özel satışların net sonucu ${p.year}: bu satış olmadan ${f.eur(p.before)}, bu satışla ${f.eur(p.after)}.`,
  'simulation.lossesSetOff': (p, f) =>
    `Mahsup edilen zararlar yılın kazancını ${f.eur(p.used)} azaltır: vergiye tabi kalan ${f.eur(p.taxable)}.`,
  'simulation.carryForward': (p, f) =>
    `${p.year} sonunda kalan devreden zarar: bu satış olmadan ${f.eur(p.before)}, bu satışla ${f.eur(p.after)}.`,
  'simulation.waitUntil': (p, f) =>
    `Kazancın ${f.eur(p.taxableGain)} kadarı, bir yıl veya daha kısa süre elde tutulan coinlerden geliyor. ${f.date(p.date)} tarihinde veya sonrasında satılırsa satışın tamamı vergisiz olur (başka bir şey değişmezse).`,
  'simulation.lossExpires': (p, f) =>
    `Bir yıl veya daha kısa süre elde tutulan coinlerdeki zarar (${f.eur(p.loss)}) sayılır ve yılın vergiye tabi sonucunu azaltır. ${f.date(p.date)} tarihinden itibaren aynı satış vergisiz olurdu ve zarar artık sayılmazdı.`,
  'simulation.capital': (p, f) =>
    `Kazancın ${f.eur(p.gain)} kadarı yeni varlıklardan geliyor (planlanan reform): sermaye geliridir, ne zaman satarsanız satın vergilenir. Yılın vergiye tabi sermaye geliri: ${f.eur(p.taxableBefore)} → ${f.eur(p.taxableAfter)}; tahminî sabit oranlı vergi ${f.eur(p.taxBefore)} → ${f.eur(p.taxAfter)}.`,
  'simulation.otherYear': (p, f) => `Vergiye tabi özel satış geliri ${p.year}: ${f.eur(p.before)} → ${f.eur(p.after)} (geri veya ileri taşınan zarar).`,
  'simulation.disclaimer': () =>
    'Bugünkü verilerinizden bir tahmin: gerçek fiyat, ücretler ve sonraki işlemler sonucu değiştirir. Gelir vergisinin kendisi hesaplanmaz; vergiye tabi kazanç kişisel oranınızla vergilenir.',
  'simulation.invalidAmount': () => '0 değerinden büyük bir miktar girin.',
  'simulation.invalidPrice': () => '0 € veya daha yüksek bir fiyat girin.',
  'simulation.invalidFee': () => '0 € veya daha yüksek bir ücret girin.',
  'simulation.insufficient': (p, f) =>
    `${f.amount(p.requested)} satmak istiyorsunuz, ama verilerinize göre ${p.wallet ? `“${p.wallet}” cüzdanında` : 'cüzdanlarınızda'} yalnızca ${f.amount(p.available)} var.`,
  'simulation.beforeLast': (p, f) =>
    `Son işleminizin gününü (${f.date(p.date)}) veya sonrasını seçin: daha erken bir satış, ardından gelen satışların lotlarını değiştirirdi.`,

  /* loss harvesting ------------------------------------------------------------ */
  'amounts.taxFree': (p, f) =>
    `Bir satış önce ${p.pooled ? 'tüm cüzdanların' : 'cüzdanın'} en eski coinlerini alır. ` +
    (Number(p.amount.amount) === 0
      ? `${f.date(p.date)} tarihinde bunların ilkleri henüz bir yıldan uzun süredir elde değil: kazanç ilk coinden itibaren hesaba katılır.`
      : `${f.date(p.date)} tarihinde ${p.all ? 'tamamı' : 'ilk kısmı'}, yani ${f.amount(p.amount)}, bir yıldan uzun süredir elde: bunların kazancı vergisizdir.`),
  'amounts.taxFreeIn': (p, f) =>
    `Cüzdan seçilmezse önce en çok coin olan cüzdan satılır. Yalnızca “${p.wallet}” cüzdanından, kazanç hesaba katılmaya başlamadan ${f.amount(p.amount)} satılabilir.`,
  'amounts.borrowed': (p, f) =>
    `Bir satış önce ${p.pooled ? 'tüm cüzdanlardaki' : 'cüzdandaki'} en eski coinleri alır. Ödünç alınan coinler de bu sırada yer alır; burada ${f.amount(p.amount)} ${Number(p.after.amount) === 0 ? 'sıranın en başında' : `ilk ${f.amount(p.after)} biriminden sonra`} duruyor. ` +
    'Satışlarının sonucu, ne kadar önce ödünç alınmış olurlarsa olsunlar, ancak geri verildiklerinde belli olur ve o zaman sayılır. Bu yüzden onlara uzanan bir miktar gösterilmez.',
  'amounts.belowLimit': (p, f) =>
    `Yılın sonucu şu anda ${f.eur(p.before)}. Yılın ${f.eur(p.limit)} tutarındaki sınırın altında kalması için en fazla ${f.amount(p.amount)} satılabilir${p.margin === null ? '' : ` (satış anında fiyat ${shareOf(p.margin, f)} kadar yüksek olsa bile)`}. Ücret kazancı azaltır, bu yüzden aynı miktar ücretle de sınırın altında kalır.`,
  'amounts.reached': (p, f) =>
    `Yıl ${f.eur(p.limit)} tutarındaki sınıra ulaştı (${f.eur(p.amount)}): en fazla bir yıl elde tutulan coinlerden gelen her yeni kazanç vergilendirilir.`,
  'harvest.none': (p, f) =>
    `${f.date(p.date)} fiyatlarıyla, bir yıl veya daha kısa süre elde tutulan hiçbir coinin değeri maliyetinin altında değil: gerçekleştirilip sayılabilecek bir zarar yok.`,
  'harvest.available': (p, f) =>
    `${f.date(p.date)} fiyatlarıyla satış yapılırsa, ${p.count} satıştan (cüzdan ve coin başına) ${f.eur(p.loss)} tutarına kadar sayılan zarar gerçekleşebilir.`,
  'harvest.behindGains': (p, f) =>
    `${f.date(p.date)} fiyatlarıyla, zararı tek başına gerçekleştirilemeyen alımlar var: ${p.assets}. Satışta önce aynı cüzdanın daha eski alımları kullanılır ve onların kazancı daha büyüktür.`,
  'harvest.holdingPeriod': () =>
    'Yalnızca bir yıl veya daha kısa süre elde tutulan coinlerin zararı sayılır. Daha uzun süre elde tutulan coinlerde kazanç nasıl vergisizse zarar da öyle sayılmaz; onları satmak bir işe yaramaz.',
  'harvest.fifo': (p) =>
    `Bir satış coinlerini seçemez: önce ${p.pooled ? 'tüm cüzdanların (ortak maliyet havuzu)' : 'cüzdanın'} en eski coinlerini alır. Bu yüzden her öneri, zararı hâlâ işe yarayan son alıma kadar her şeyi, öndeki daha eski coinler dahil, satar.`,
  'harvest.sellsTaxFree': () =>
    'Bazı öneriler önce daha eski, artık vergisiz olan coinleri satar. Geri alındıklarında yeni bir alış tarihi alırlar: sonradan doğacak kazanç bir yıl boyunca yeniden vergiye tabi olur.',
  'harvest.sellsBorrowed': () =>
    'Bazı öneriler önce ödünç alınan coinleri satar. Bunun sonucu ancak geri verildiklerinde belli olur ve o zaman sayılır: o yıl bir kazanç ya da zarar olabilir.',
  'harvest.target': (p, f) =>
    `Net kazanç (${f.eur(p.amount)}) sınıra (${f.eur(p.limit)}) ulaşıyor, bu yüzden tamamı vergiye tabi. ${f.eur(p.target)} tutarından büyük bir gerçekleşmiş zarar yılı sınırın altına indirir; o zaman yalnızca ${f.eur(p.target)} değil, net kazancın tamamı vergisiz olur.`,
  'harvest.targetSales': (p, f) =>
    `Bunun için en küçük satış ${f.eur(p.loss)} zarar gerçekleştirir: net sonuç ${f.eur(p.after)} olur, yani sınırın (${f.eur(p.limit)}) altına iner.`,
  'harvest.margin': (p, f) =>
    `Miktar, fiyat için bir pay bırakır: satış anında coinler ${shareOf(p.margin, f)} kadar pahalı olsa bile yeterlidir.`,
  'harvest.notEnough': (p, f) =>
    `Tüm zararlar birlikte (${f.eur(p.loss)}) net kazancı ${f.eur(p.amount)} → ${f.eur(p.after)} düşürür; bu hâlâ sınırda (${f.eur(p.limit)}) veya üzerinde${p.taxable === p.taxableAfter ? '.' : `: vergiye tabi tutar ${f.eur(p.taxable)} yerine ${f.eur(p.taxableAfter)} olur.`}`,
  'harvest.lossesCover': (p, f) =>
    `Mahsup edilen zararlar kazancı zaten ${f.eur(p.used)} azaltıyor: vergiye tabi kalan ${f.eur(p.taxable)}. Şimdi gerçekleştirilen bir zarar bu yılın vergisini en çok bu tutar üzerinden azaltır; fazlası, devreden zararın daha büyük bir kısmını sonraki yıllara bırakır.`,
  'harvest.below': (p, f) =>
    `Yıl şimdilik vergisiz (${f.eur(p.amount)}, ${f.eur(p.limit)} sınırının altında). ${f.eur(p.amount)} tutarına kadar bir zarar, yeni kazançlara daha çok yer bırakmak dışında bu yıl hiçbir şeyi değiştirmez; ancak bunu aşan zarar yılın zararı olur.`,
  'harvest.noGain': (p, f) => `Şimdiye kadar net kazanç yok (${f.eur(p.amount)}): gerçekleşen ve sayılan her zarar, yılın zararını büyütür.`,
  'harvest.lossYear': (p) =>
    `Yılın zararı önce ${p.year - 1} yılına geri taşınır (oradaki vergiye tabi özel satış kazancına karşı), kalanı sonraki yıllara devredilir. Satış simülatörü her yıldaki etkisini gösterir.`,
  'harvest.deadline': (p) =>
    `${p.year} yılında sayılması için satışın 31.12.${p.year} tarihine kadar ve coinler tam bir yıl elde tutulmadan önce yapılması gerekir; her öneri kendi son gününü gösterir.`,
  'harvest.rebuy': () =>
    'Coinleri hemen geri almak: Alman hukukunda “wash sale” kuralı yoktur; BFH, hisseleri zararına satıp aynılarını aynı gün başka bir fiyattan geri almayı kötüye kullanma (§ 42 AO) saymadı. Kripto için henüz bir karar yok. Geri alınan coinlerin elde tutma süresi yeniden başlar.',
  'harvest.unpriced': (p) => `Fiyatı olmadığı için bakılmayanlar: ${p.assets}.`,
  'harvest.capital': () => 'Planlanan reforma göre yeni varlıklar bu planın parçası değildir: kazançları ve zararları sermaye geliridir.',
  'harvest.prices': (p, f) =>
    `Değerler ${f.date(p.date)} tarihli bilinen son fiyatlarladır; gerçek satış fiyatı, ücretler ve alış satış farkı sonucu değiştirir. Hiçbir şey satılmaz; öneriler yalnızca bir satışın ne yapacağını gösterir.`,

  /* source of funds ------------------------------------------------------------ */
  'funds.target': (p, f) =>
    `${f.date(p.date)} tarihinde “${p.wallet}” cüzdanından ${f.amount(p.amount)} çıktı${p.to ? `, kendi “${p.to}” cüzdanınıza` : ''}${p.value === null ? '' : ` (değeri ${f.eur(p.value)})`}.`,
  'funds.planned': (p, f) =>
    `Planlanan: ${f.date(p.date)} tarihinde “${p.wallet}” cüzdanından ${f.amount(p.amount)} çıkacak${p.value === null ? '' : ` (değeri ${f.eur(p.value)})`}. Bunun için kullanılacak coinler ve eurolar, son işlemden sonra hâlâ elde olanlardır.`,
  'funds.valueAtCost': (p) => `O tarihte ${p.asset} için piyasa fiyatı yok: çıkış, coinlerinin alış maliyetiyle değerlendi.`,
  'funds.noValue': (p) => `O tarihte ${p.asset} için piyasa fiyatı yok, maliyeti de bilinmiyor: çıkışın değeri belli değil.`,
  'funds.method': () =>
    'Coinler, vergi hesabındakiyle aynı lotlarla izlenir (cüzdan başına ilk giren ilk çıkar, kendi cüzdanlar arasındaki her taşımada da); euro ve diğer para birimleri ise her hesapta geliş sırasıyla. Bir işlemin getirdiğinin yalnızca bir kısmı izleniyorsa, karşılığında ödenenin aynı payıyla, yani ücretler dahil ilk kısmıyla eşleştirilir.',
  'funds.pooled': () => 'Ortak maliyet havuzu (ayar): coinler tüm cüzdanlar üzerinden eşleştirilir, bu yüzden kendi cüzdanlar arasındaki taşımalar yolda görünmez.',
  'funds.missing': (p, f) =>
    `${f.date(p.date)} tarihinde “${p.wallet}” cüzdanından ${f.amount(p.amount)} çıktı, oysa verilerde oraya hiç gelmemiş: kaynağı bilinmiyor (eksik geçmiş).`,
  'funds.paidOutside': (p, f) =>
    `“${p.wallet}” üzerindeki ${f.date(p.date)} tarihli bir alım için ${f.amount(p.amount)}, satıcıya banka havalesiyle ödendi: pazar yeri para tutmaz, bu yüzden para doğrudan alıcının banka hesabından geldi.`,
  'funds.ownMoney': (p, f) =>
    `${f.date(p.date)} tarihinde “${p.wallet}” üzerinde ${f.amount(p.amount)}, verilerdeki hesapların dışındaki parayla (nakit veya banka hesabı) ödendi; bu, hesap sahibinin kendi beyanıdır.`,
  'funds.cryptoDeposit': (p, f) =>
    `${f.date(p.date)} tarihinde “${p.wallet}” cüzdanına, verilerde olmayan bir adresten ${f.amount(p.amount)} geldi${p.value === null ? '' : `; ${f.eur(p.value)} sayıldı (geldiği andaki piyasa değeri)`}.`,
  'funds.free': (p, f) =>
    `${f.date(p.date)} tarihinde “${p.wallet}” cüzdanına bedelsiz ${f.amount(p.amount)} geldi (${{ gift: 'hediye', airdrop: 'airdrop', 'hard-fork': 'hard fork' }[p.kind]})${p.value === null ? '; o gün piyasa fiyatı yoktu, bu yüzden değerleri bilinmiyor' : `; ${f.eur(p.value)} sayıldı (o günkü piyasa değeri)`}. Vergi hesabında maliyetleri 0 € olarak kalır.`,
  'advice.fundsMissing': () => 'Boşluğu kapatmak için eksik işlemleri veya cüzdanı içe aktarın.',
  'advice.fundsCryptoDeposit': () => 'Kendi cüzdanınızdan geldiyse, paranın daha önce nereden geldiğini göstermek için o cüzdanı içe aktarın.',
  'funds.truncated': () => 'İzleme kesildi: çok fazla parçaya ayrılıyor. Gösterilen kaynaklar, çıkışın yalnızca bir kısmını kapsar.',
  'funds.unpriced': () => 'Bazı tutarların bilinen bir euro değeri yok (o gün fiyat yok). Toplamlarda yer almazlar; bu yüzden yolda ne kazanıldığı veya kaybedildiği söylenemez.',
  'funds.result': (p, f) =>
    p.value === null || p.change === null
      ? `Kaynakların toplamı: ${f.eur(p.origins)}.`
      : `Kaynaklar ${f.eur(p.origins)} ${p.change.startsWith('-') ? '−' : '+'} yoldaki değişim ${f.eur(p.change.replace(/^-/, ''))} (alım satımlar, fiyat değişimleri, ücretler) = çıkışın değeri ${f.eur(p.value)}.`,
  'funds.unknownTransaction': () => 'Bu işlem verilerde yok (veya artık yok).',
  'funds.noOutflow': () => 'Yalnızca bir cüzdandan bir şeyin çıktığı işlemler geriye doğru izlenebilir.',
  'funds.pooledTransfer': () =>
    'Ortak maliyet havuzunda (ayar) kendi cüzdanlar arasındaki taşımalar lot taşımaz, bu yüzden bir transfer izlenemez. Onun yerine para çekme işlemini veya satışı izleyin ya da ayarlarda cüzdan başına lotlara geçin.',
  'funds.invalidAmount': () => '0 değerinden büyük bir miktar girin.',
  'funds.beforeLast': (p, f) => `Son işleminizin gününü (${f.date(p.date)}) veya sonrasını seçin.`,
};
