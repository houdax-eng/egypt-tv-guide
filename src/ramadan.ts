// Ramadan series list, one entry per poster the user sent (41).
// Nothing is added here until there is a real poster: the tab shows an empty
// state rather than inventing titles. Every fact below is read off that series'
// own poster, so a label the poster does not carry is simply absent.
//
// Channels are deliberately not stored here: the posters disagree about them,
// so the app shows no channel line and no channel filter until that is settled.
//
// The poster image lives at site/ramadan/<id>.jpg and is served as ramadan/<id>.jpg.
// id is the image hash, so replacing one poster is just overwriting that file:
// no code changes, and the swap shows up on the next load.

export type RamadanSeries = {
    id: string;
    title: string;
    poster: string;
    episodes?: number;
    cast?: string[];
    facts: [string, string][];
};

export const ramadanSeries: RamadanSeries[] = [
    {
        id: "b707b896",
        title: "بنت إمبارح",
        poster: "ramadan/b707b896.jpg",
        episodes: 15,
        cast: ["ليلى علوي", "إنجي المقدم", "ياسمينا العبد"],
        facts: [
            ["تأليف", "منة لطفي"],
            ["إنتاج", "Magic Beans / أحمد الجنايني"],
            ["إخراج", "ثروت مصطفي"],
        ],
    },
    {
        id: "f4973d35",
        title: "ميس هناء",
        poster: "ramadan/f4973d35.jpg",
        episodes: 15,
        cast: ["أسماء جلال", "أحمد خالد صالح", "سارة عبد الرحمن", "سما إبراهيم"],
        facts: [
            ["تأليف", "إياد صالح"],
            ["إنتاج", "TVision / طارق الجنايني"],
            ["إخراج", "سلمى الكاشف"],
        ],
    },
    {
        id: "84a81b37",
        title: "ديجا",
        poster: "ramadan/84a81b37.jpg",
        episodes: 15,
        cast: ["سلمى أبو ضيف", "علي قاسم"],
        facts: [
            ["تأليف", "ورشة سرد (مريم نعوم)"],
            ["إنتاج", "BlueBee Productions / محمد مشيشت"],
            ["إخراج", "أحمد قورة"],
        ],
    },
    {
        id: "db1e85d7",
        title: "قريب غريب",
        poster: "ramadan/db1e85d7.jpg",
        episodes: 15,
        cast: ["دياب", "أسماء أبو اليزيد", "ميمي جمال", "إسماعيل فرغلي"],
        facts: [
            ["تأليف", "نجلاء الحديني"],
            ["إنتاج", "E-Producers / عبدالله أبو الفتوج"],
            ["إخراج", "معتز التوني"],
        ],
    },
    {
        id: "245aaa8d",
        title: "من الشك لليقين",
        poster: "ramadan/245aaa8d.jpg",
        episodes: 30,
        cast: ["حمزة العيلي", "أشرف عبد الباقي", "مراد مكرم", "حسن مالك"],
        facts: [
            ["معالجة درامية", "محمد هشام عبية"],
            ["إنتاج", "Media Hub / Aroma Studios — سعدي جوهر / تامر مرتضي"],
            ["إخراج", "كاملة أبو ذكري"],
        ],
    },
    {
        id: "9cd58101",
        title: "بدون سكر",
        poster: "ramadan/9cd58101.jpg",
        episodes: 15,
        cast: ["ريهام حجاج", "شريف سلامة", "أحمد خالد صالح", "أنوشكا"],
        facts: [
            ["تأليف", "محمد ناير"],
            ["إنتاج", "Apple Productions / محمد مشيش"],
            ["إخراج", "حسان نعمة"],
        ],
    },
    {
        id: "1966c43a",
        title: "بأي تمن",
        poster: "ramadan/1966c43a.jpg",
        episodes: 15,
        cast: ["روجينا", "أحمد مجدي", "نيكول سابا", "نبيل عيسى"],
        facts: [
            ["تأليف", "غادة عبدالعالم"],
            ["إنتاج", "Inspire Studio"],
            ["إخراج", "تامر عشرى"],
        ],
    },
    {
        id: "3dbac14f",
        title: "ونس",
        poster: "ramadan/3dbac14f.jpg",
        episodes: 15,
        cast: ["أحمد داود", "عائشة بن أحمد", "وفاء عامر", "كمال أبو رية"],
        facts: [
            ["تأليف", "محمود حمدان"],
            ["إنتاج", "White Films / مصطفي العوضي + El Batros / كامل أبو علي"],
            ["إخراج", "أحمد محسن"],
        ],
    },
    {
        id: "13c7c14c",
        title: "القناع",
        poster: "ramadan/13c7c14c.jpg",
        episodes: 15,
        cast: ["ياسر جلال", "خالد سليم", "بسمة", "هيدي كرم"],
        facts: [
            ["تأليف", "محمد السوري"],
            ["إنتاج", "Forever Drama / مها سليم"],
            ["إخراج", "هشام الرشيدي"],
        ],
    },
    {
        id: "418d460e",
        title: "نجم الموسم",
        poster: "ramadan/418d460e.jpg",
        episodes: 15,
        cast: ["أحمد فهمي", "ياسمين رئيس", "عمرو عبدالعزيز", "بيومي فؤاد"],
        facts: [
            ["تأليف", "ورشة Exi (إشراف: أحمد فهمي)"],
            ["إنتاج", "Synergy / تامر مرسي"],
            ["إخراج", "حسين المنباوي"],
        ],
    },
    {
        id: "47fe0fd5",
        title: "خيوط من ذهب",
        poster: "ramadan/47fe0fd5.jpg",
        episodes: 15,
        cast: ["غادة عبدالرازق", "جوري بكر", "نسرين أمين", "صبري فواز"],
        facts: [
            ["تأليف", "أيمن سلامة"],
            ["إنتاج", "MGR / ممدوح شاهين"],
            ["إخراج", "أحمد حسن"],
        ],
    },
    {
        id: "2abdbd1f",
        title: "المداح — أسطورة السبعة",
        poster: "ramadan/2abdbd1f.jpg",
        episodes: 30,
        cast: ["حمادة هلال", "فتحي عبدالوهاب", "هبة مجدي", "خالد سرحان"],
        facts: [
            ["تأليف", "أمين جمال ووليد أبو المجد وشريف يسري"],
            ["إنتاج", "Cedars Art / صادق صبّاح"],
            ["إخراج", "أحمد سمير فرج"],
        ],
    },
    {
        id: "9b192bbd",
        title: "الظل — بين عالمين",
        poster: "ramadan/9b192bbd.jpg",
        episodes: 15,
        cast: ["يوسف الشريف", "مريم الخشت", "محمد كيلاني", "هند عبدالحليم"],
        facts: [
            ["تأليف", "عمرو سمير عاطف"],
            ["إنتاج", "Forever Drama / مها سليم"],
            ["إخراج", "أحمد نادر جرجس"],
        ],
    },
    {
        id: "ccc2087e",
        title: "المصحة",
        poster: "ramadan/ccc2087e.jpg",
        episodes: 15,
        cast: ["وفاء عامر", "سارة سلامة", "عمرو عبدالجليل", "ناصر سيف"],
        facts: [
            ["تأليف", "حسين مصطفي محرم"],
            ["إنتاج", "رمسيس المصري / محروس المصري"],
            ["إخراج", "چوزيف فوزي"],
        ],
    },
    {
        id: "eb1ddb16",
        title: "أعلام وراثة",
        poster: "ramadan/eb1ddb16.jpg",
        episodes: 15,
        cast: ["عمرو عبدالجليل", "سهر الصايغ", "انتصار", "أحمد فهيم"],
        facts: [
            ["تأليف", "كريم سرور + هبة الحسيني"],
            ["إنتاج", "محمد عطية الديب"],
            ["إخراج", "حسن صالح"],
        ],
    },
    {
        id: "9f7b8e4a",
        title: "الخال والد",
        poster: "ramadan/9f7b8e4a.jpg",
        episodes: 15,
        cast: ["علي ربيع", "نجلاء بدر", "بسنت أبو باشا", "دنيا سامي"],
        facts: [
            ["تأليف", "أمين جمال"],
            ["إنتاج", "Masha Entertainment / أمير شوفي"],
            ["إخراج", "وائل فرج"],
        ],
    },
    {
        id: "5b4ce533",
        title: "شارع ناهيا",
        poster: "ramadan/5b4ce533.jpg",
        episodes: 15,
        cast: ["جومانا مراد"],
        facts: [
            ["تأليف", "محمد الشواف"],
            ["إنتاج", "BlueBee Productions / محمد مشيشت"],
            ["إخراج", "ضياء حبيب"],
        ],
    },
    {
        id: "183f7ba5",
        title: "نظرية طوسون",
        poster: "ramadan/183f7ba5.jpg",
        episodes: 15,
        cast: ["حسن الرداد", "شيرين", "ندى موسى", "انتصار"],
        facts: [
            ["إنتاج", "MGR / ممدوح شاهين"],
            ["إخراج", "منال الصيفي"],
        ],
    },
    {
        id: "123d02ca",
        title: "ع السكة",
        poster: "ramadan/123d02ca.jpg",
        episodes: 15,
        cast: ["كارولين عزمي", "رحمة أحمد", "محمد محمود", "محمود الليثي"],
        facts: [
            ["تأليف", "ريم القماش"],
            ["إنتاج", "E-Producers / عبدالله أبو الفتوج"],
            ["إخراج", "كوثر يونس"],
        ],
    },
    {
        id: "400d37f8",
        title: "من حبي فيك",
        poster: "ramadan/400d37f8.jpg",
        episodes: 15,
        cast: ["هنا الزاهد", "أحمد عبدالوهاب", "صفاء الطوخي", "جهاد حسام الدين"],
        facts: [
            ["تأليف", "محمد رجاء"],
            ["إنتاج", "Masha Entertainment / أمير شوفي"],
            ["إخراج", "محمود عبدالتواب"],
        ],
    },
    {
        id: "d767199c",
        title: "لا تسقط بالتقادم",
        poster: "ramadan/d767199c.jpg",
        episodes: 15,
        cast: ["كندة علوش", "أحمد صفوت", "محمود حافظ", "محسن محيي الدين"],
        facts: [
            ["تأليف", "عمرو أبو زيد + أحمد هشام"],
            ["إنتاج", "فري برودكشن / محمود عبدالحافظ + أرو / فيلم برودكشن"],
            ["إخراج", "زياد الوشاحي"],
        ],
    },
    {
        id: "c835e939",
        title: "حليمة جبران",
        poster: "ramadan/c835e939.jpg",
        episodes: 30,
        cast: ["مي عمر", "محمد رياض", "نشوى مصطفى", "بيومي فؤاد"],
        facts: [
            ["تأليف", "مهاب طارق"],
            ["إنتاج", "Sadaf Media Production / حسن عسيري + Media Life / طارق فهمي + محمد عبدالوقاب"],
            ["إخراج", "محمد بكير"],
        ],
    },
    {
        id: "c94985d0",
        title: "اعتراف",
        poster: "ramadan/c94985d0.jpg",
        episodes: 15,
        cast: ["كريم فهمي", "جميلة عوض", "درة"],
        facts: [
            ["تأليف", "كريم فهمي"],
            ["إنتاج", "Synergy / تامر مرسي"],
            ["إخراج", "محمد الخبيري"],
        ],
    },
    {
        id: "7a589a4b",
        title: "قاصد طريق",
        poster: "ramadan/7a589a4b.jpg",
        episodes: 15,
        cast: ["إياد نصار", "ناهد السباعي", "محمود عبد المغني", "صدقي صخر"],
        facts: [
            ["تأليف", "عبدالرحيم كمال"],
            ["إنتاج", "A2 Studios / أحمد تيمور + أكمل شهير"],
            ["إخراج", "أكمل شهير"],
        ],
    },
    {
        id: "8e267cb9",
        title: "الصور الخاصة لمريم",
        poster: "ramadan/8e267cb9.jpg",
        episodes: 15,
        cast: ["ريهام عبد الغفور", "محمد علاء", "تامر نبيل"],
        facts: [
            ["تأليف", "ورشة سرد (مريم نعوم)"],
            ["إنتاج", "BlueBee Productions / محمد مشيشت"],
            ["إخراج", "مريم الناجوري"],
        ],
    },
    {
        id: "00b6894f",
        title: "180",
        poster: "ramadan/00b6894f.jpg",
        episodes: 15,
        cast: ["عمرو يوسف", "أمير المصري", "ميرنا نور الدين", "أحمد فهيم"],
        facts: [
            ["تأليف", "محمد حجاب"],
            ["إنتاج", "K-Media / كريم أبو ذكري"],
            ["إخراج", "أحمد ماجد المصري"],
        ],
    },
    {
        id: "f2596a22",
        title: "في حتة تانية",
        poster: "ramadan/f2596a22.jpg",
        episodes: 15,
        cast: ["محمد فراج", "صابرين", "سماح أنور", "أحمد مجدي"],
        facts: [
            ["تأليف", "محمد رجاء"],
            ["إنتاج", "العدل جروب / جمال العدل"],
            ["إخراج", "محمد العدل"],
        ],
    },
    {
        id: "7abc7202",
        title: "الخاطبة",
        poster: "ramadan/7abc7202.jpg",
        episodes: 15,
        cast: ["أمينة خليل", "فدوى عابد", "هناء الشوربجي", "عارفة عبد الرسول"],
        facts: [
            ["تأليف", "يسر طاهر"],
            ["إنتاج", "Media Hub / سعدي جوهر"],
            ["إخراج", "سارة نوح"],
        ],
    },
    {
        id: "11e618bd",
        title: "حرب باردة",
        poster: "ramadan/11e618bd.jpg",
        episodes: 15,
        cast: ["طارق لطفي", "غادة عادل", "أحمد رزق", "فيفي عبده"],
        facts: [
            ["تأليف", "محمد سيد بشير"],
            ["إنتاج", "Magic Beans / أحمد الجنايني"],
            ["إخراج", "أحمد جوبا"],
        ],
    },
    {
        id: "e44f689e",
        title: "سلطان الديب",
        poster: "ramadan/e44f689e.jpg",
        episodes: 30,
        cast: ["أحمد العوضي", "يارا السكري", "رانيا يوسف", "سوسن بدر"],
        facts: [
            ["تأليف", "محمود حمدان"],
            ["إنتاج", "Synergy / تامر مرسي"],
            ["إخراج", "محمد عبدالسلام"],
        ],
    },
    {
        id: "18ab7e43",
        title: "روح وجسد",
        poster: "ramadan/18ab7e43.jpg",
        episodes: 15,
        cast: ["غادة عبدالرازق", "نور"],
        facts: [
            ["تأليف", "أمجد الشرقاوي + شادي محسن"],
            ["إنتاج", "MGR / ممدوح شاهين"],
            ["إخراج", "أمير شوفي"],
        ],
    },
    {
        id: "de16502e",
        title: "أبو الذهب — حكاية شمس وقمر",
        poster: "ramadan/de16502e.jpg",
        episodes: 30,
        cast: ["مصطفى شعبان", "نيللي كريم", "أحمد بدير", "سلوى عثمان"],
        facts: [
            ["تأليف", "محمود حجاج"],
            ["إنتاج", "Synergy / تامر مرسي"],
            ["إخراج", "محمد أسامة"],
        ],
    },
    {
        id: "9418b340",
        title: "تمكين",
        poster: "ramadan/9418b340.jpg",
        episodes: 30,
        cast: ["عمرو سعد", "خالد الصاوي", "ياسمين صبري", "أحمد زاهر"],
        facts: [
            ["تأليف", "محمد سامي + خالد صلاح + أحمد حلبية + محمود فوزي"],
            ["إنتاج", "Synergy / تامر مرسي"],
            ["إخراج", "محمد سامي"],
        ],
    },
    {
        id: "8d4dea66",
        title: "مصلحة الجوازات",
        poster: "ramadan/8d4dea66.jpg",
        episodes: 15,
        cast: ["شيكو", "نسرين أمين", "محمد محمود", "سوسن بدر"],
        facts: [
            ["تأليف", "أمين جمال"],
            ["إنتاج", "Sadaf Media Production / حسن عسيري + Media Life / طارق فهمي + محمد عبدالوقاب"],
            ["إخراج", "حسام علي"],
        ],
    },
    {
        id: "335754c2",
        title: "17 متر",
        poster: "ramadan/335754c2.jpg",
        episodes: 15,
        cast: ["هشام ماجد", "هنادي مهنا", "محمد عبد الرحمن", "عماد رشاد"],
        facts: [
            ["تأليف", "مصطفي صقر + محمد عز + أحمد زكريا + إسلام عمار"],
            ["إنتاج", "E-Producers / عبدالله أبو الفتوج"],
            ["إخراج", "كريم الشناوي"],
        ],
    },
    {
        id: "801a413f",
        title: "قلب شمس",
        poster: "ramadan/801a413f.jpg",
        episodes: 16,
        cast: ["يسرا", "محمد سامي", "درة", "إنجي المقدم"],
        facts: [
            ["تأليف وإخراج", "محمد سامي"],
            ["إنتاج", "Forever Drama / مها سليم"],
        ],
    },
    {
        id: "2c373b0c",
        title: "فرق شاسع",
        poster: "ramadan/2c373b0c.jpg",
        episodes: 15,
        cast: ["مي عز الدين", "خالد كمال", "لبنى ونس", "نهى عابدين"],
        facts: [
            ["تأليف", "وسام صبري"],
            ["إنتاج", "E-Producers / عبدالله أبو الفتوج"],
            ["إخراج", "إسلام خيري"],
        ],
    },
    {
        id: "5500e423",
        title: "نيللي وشريهان 2",
        poster: "ramadan/5500e423.jpg",
        episodes: 30,
        cast: ["دنيا سمير غانم", "إيمي سمير غانم", "مصطفى خاطر", "بيومي فؤاد"],
        facts: [
            ["تأليف", "كريم يوسف"],
            ["إنتاج", "El Sobky Production / أحمد السبكي"],
            ["إخراج", "أحمد الجندي"],
        ],
    },
    {
        id: "7a31a4a6",
        title: "كتف في كتف",
        poster: "ramadan/7a31a4a6.jpg",
        episodes: 15,
        cast: ["أحمد السقا", "أحمد غزي", "سيد رجب", "چنا الأشقر"],
        facts: [
            ["تأليف", "مهاب طارق"],
            ["إنتاج", "Cedars Art Production / صادق صبّاح"],
            ["إخراج", "شادي عبدالسلام"],
        ],
    },
    {
        id: "21df6248",
        title: "عشماوي",
        poster: "ramadan/21df6248.jpg",
        episodes: 30,
        cast: ["محمد رمضان", "إسعاد يونس", "باسم سمرة", "يسرا اللوزي"],
        facts: [
            ["تأليف", "محمد إسماعيل أمين"],
            ["إنتاج", "Cedars Art Production / صادق صبّاح"],
            ["إخراج", "بيتر ميمي"],
        ],
    },
    {
        id: "4b450d24",
        title: "الفلكي",
        poster: "ramadan/4b450d24.jpg",
        episodes: 15,
        cast: ["أحمد مكي", "جيهان الشماشرجي", "أحمد وفيق", "سوسن بدر"],
        facts: [
            ["تأليف", "أحمد مراد + فاروق هاشم + مصطفي عمر"],
            ["إنتاج", "Synergy / تامر مرسي"],
            ["إخراج", "أبو بكر شوقي"],
        ],
    },
];
