// Ramadan series list. Nothing is added here until there is a real reference:
// the tab shows an empty state rather than inventing titles. To add a series,
// append one object per row; the tab renders the list as soon as it is non-empty.
export type RamadanStatus = 'مؤكد' | 'متوقع';

export type RamadanSeries = {
    title: string;
    channel: string;
    time: string;
    status: RamadanStatus;
};

export const ramadanSeries: RamadanSeries[] = [];
