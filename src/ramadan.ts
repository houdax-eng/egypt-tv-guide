// Ramadan series list. Nothing is added here until there is a real reference:
// the tab shows an empty state rather than inventing titles. To add a series,
// append one object per row; the tab renders the list as soon as it is non-empty.
// Leave a field out when it is not known, and leave `time` empty until there is a
// real air time: the card shows no time area at all rather than a placeholder.
export type RamadanStatus = 'مؤكد' | 'متوقع';

export type RamadanSeries = {
    title: string;
    channels?: string[];
    episodes?: number;
    writer?: string;
    director?: string;
    production?: string;
    time?: string;
    status?: RamadanStatus;
};

export const ramadanSeries: RamadanSeries[] = [
    {
        title: 'المصحة',
        episodes: 15,
        writer: 'حسين مصطفي محرم',
        director: 'چوزيف فوزي',
        production: 'رمسيس المصري ومحروس المصري',
    },
    {
        title: 'أعلام وراثة',
        episodes: 15,
        writer: 'كريم سرور وهبة الحسيني',
        director: 'حسن صالح',
        production: 'محمد عطية الديب',
    },
    {
        title: 'الخال والد',
        channels: ['MBC', 'MBC 2', 'MBC دراما'],
        episodes: 15,
        writer: 'أمين جمال',
        director: 'وائل فرج',
        production: 'Masha Entertainment وأمير شوفي',
    },
    {
        title: 'شارع ناهيا',
        channels: ['المتحدة', 'WATCH IT'],
        episodes: 15,
        writer: 'محمد الشواف',
        director: 'ضياء حبيب',
        production: 'BlueBee Productions ومحمد مشيشت',
    },
    {
        title: 'نظرية طوسون',
        channels: ['النهار', 'النهار دراما'],
        episodes: 15,
        director: 'منال الصيفي',
        production: 'MGR وممدوح شاهين',
    },
    {
        title: 'ع السكة',
        channels: ['MBC', 'MBC 2', 'MBC دراما'],
        episodes: 15,
        writer: 'ريم القماش',
        director: 'كوثر يونس',
        production: 'E-Producers وعبدالله أبو الفتوح',
    },
];
