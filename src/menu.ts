// Every word in the side menu lives here, so changing a sentence is one edit.
// Mahmoud sees these two texts in the panel; the parent relayed them word for word.
export const MENU = {
    head: {
        updated: 'آخر تحديث',
    },
    title: 'القائمة',
    about: {
        title: 'عن التطبيق',
        body: 'دليل مواعيد القنوات المصرية والعربية. بيعرض إيه اللي شغال دلوقتي على كل قناة، وبيحدّث نفسه لوحده.',
    },
    who: {
        title: 'من نحن',
        body: 'تطبيق صغير معمول في القاهرة، عشان تعرف إيه اللي شغال من غير ما تلف بين القنوات.',
    },
    contact: {
        title: 'تواصل مع المطور',
        url: 'https://t.me/MahmoudAhmed146',
    },
    update: {
        title: 'تحديث',
        checking: 'بيدوّر…',
        latest: 'إنت على آخر نسخة',
        newer: 'فيه نسخة أحدث، اضغط للتنزيل',
        downloading: 'بينزّل',
        installing: 'التثبيت اتفتح، اضغط تثبيت',
        needsPermission: 'اسمح للتطبيق إنه يثبّت، وبعدين اضغط تحديث تاني',
        failed: 'التنزيل فشل، جرّب تاني',
        // the bar above the tab bar
        barNew: 'فيه نسخة أحدث من التطبيق',
        barDownload: 'نزّل التحديث',
        barRetry: 'جرّب تاني',
        barOpenLink: 'افتح لينك التنزيل',
        start: 'نزّل التحديث',
        body: 'لما تنزّل التحديث التطبيق هيسألك تسمح بالتثبيت مرة واحدة. لو حصلت مشكلة، السبب هيظهر هنا.',
        upToDate: 'إنت على آخر إصدار. مفيش حاجة تتنزّل.',
        lastFail: 'آخر محاولة تحديث فشلت:',
        versionOn: 'الإصدار',
        youHave: 'عندك',
        available: 'المتاح',
        barAllow: 'اسمح بالتثبيت',
    },
    // Reading the Sat.tv grid from the phone. sat.tv refuses servers, so this is the
    // one part of the refresh that has to happen on his own connection.
    sattv: {
        title: 'تحديث القنوات',
        body: 'بيفتح sat.tv ويقرأ منه مواعيد القنوات، وبعدها الجدول بيتحدّث في التطبيق. sat.tv بترفض السيرفرات، فالتحديث بيعمل من موبايلك على الشبكة اللي إنت عليها. دوس مرة وسيبه يشتغل.',
        start: 'ابدأ التحديث',
        retry: 'جرّب تاني',
        opening: 'بفتح sat.tv…',
        openingHint: 'من الشبكة اللي إنت عليها',
        uploading: 'برفع البيانات…',
        done: 'تم. الجدول هيتحدّث في التطبيق خلال دقايق.',
        blocked: 'sat.tv رفض الاتصال من الشبكة دي. جرّب الواي فاي بدل الداتا، أو بعد شوية.',
        empty: 'sat.tv مردّش بأي برامج. جرّب تاني بعد شوية.',
        timeout: 'sat.tv خد وقت أكتر من المسموح. جرّب تاني.',
        cancelled: 'اتلغى، ومفيش حاجة اترفعت.',
        crashed: 'آخر محاولة لتحديث القنوات قفلت التطبيق قبل ما تخلص. جرّب تاني.',
        busy: 'فيه تحديث شغال بالفعل.',
        failed: 'حصلت مشكلة ومقدرناش نكمّل. جرّب تاني.',
        uploadFailed: 'جمعنا المواعيد بس الرفع فشل.',
        offline: 'اتأكد إن فيه نت، وجرّب تاني.',
        needsApp: 'التحديث ده بيشتغل من جوه التطبيق بس.',
        channels: 'قناة',
        entries: 'برنامج',
        until: 'لحد',
        rows: 'برنامج',
    },
};
