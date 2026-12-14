/* Zed Supply — store data and settings.
   Edit this file to change products, sellers, brands, promotions, vouchers and
   pricing settings. Save it and refresh the page. No build step.

   This file holds the LIVE store content. Demo content is in js/catalogue-sample.js
   and only appears with ?demo=1 in the address.

   Prices
   - Local products: priceZMW is the price shown. wasZMW (optional) shows a
     crossed-out "was" price.
   - When a promotion is live, its discount is applied automatically to the
     products listed in it.
   - China products (source: 'china') only appear when chinaOrdering is true:
       item      = priceCNY × exchangeRate × quantity
       shipping  = weightKg × quantity × shippingPerKg
       clearance = % of (item + shipping), or a fixed amount
       fee       = % of (item + shipping + clearance), or a fixed amount
*/
window.ZS_CATALOGUE = {
  settings: {
    isSample: false,             // true only in demo mode (?demo=1), set automatically
    allowDemo: true,             // set false once real sellers are live: ?demo=1 then does nothing

    // ---- Shop the World switch ----
    // false: "Shop the World" shows a coming-soon page and China products are hidden.
    // true:  China products and the landed cost calculator appear under Shop the World.
    chinaOrdering: false,

    // China pricing [ALL SAMPLE VALUES]
    exchangeRate: 3.50,          // Kwacha per 1 Chinese Yuan (CNY) [SAMPLE]
    rateUpdated: '[DATE]',
    shippingPerKg: 250,          // Kwacha per kg, air cargo to Lusaka [SAMPLE]
    clearance: { type: 'percent', value: 15 },
    fee: { type: 'percent', value: 10 },

    // Affiliate / agent tracking, added to "View original listing" links as ?ref=CODE.
    // Leave the square-bracket placeholder and nothing is added.
    tracking: { param: 'ref', value: '[TRACKING_CODE]' },

    deliveryText: 'Lusaka delivery: [__] days',  // shown on every local product

    // ---- VAT ----
    // Zambia's standard VAT rate is 16%. Only a business registered for VAT with ZRA may charge
    // it: set registered: true and the TPIN once Zed Supply is registered. included: true means
    // listed prices already include VAT (usual for shops), so totals show "Includes VAT".
    // A seller who isn't VAT-registered can set vatRegistered: false on their seller entry, and
    // their items are left out of the VAT figure.
    vat: { rate: 16, included: true, registered: false, tpin: '', verified: false }, // Enable only after business registration is confirmed.
    business: { legalName: '', streetAddress: '', supportHours: '', deliveryApproved: false, returnsApproved: false, termsApproved: false },

    // ---- Delivery days and times ----
    // Buyers pick a preferred day and time at checkout; it's confirmed on WhatsApp.
    // estimates: typical delivery time in working days, [fewest, most], by how far the parcel
    //   travels from the seller: town (same town), province (same province), country (elsewhere
    //   in Zambia), world (outside Zambia). null = not known yet: buyers see "confirmed on
    //   WhatsApp" instead of a date. With figures in, products show "Arrives Tue 4 Nov – Thu 6 Nov".
    // cutoff: orders after this hour (24-hour clock) count from the next working day.
    // leadDays: the earliest day a buyer can pick, counted from today. closedDays: 0 = Sunday … 6 = Saturday.
    // sameDay: towns where sellers who offer it deliver within their own town on the day, for
    //   orders by the cutoff hour, e.g. { cutoff: 11, towns: ['Lusaka', 'Kitwe'] }. Sellers opt in
    //   under "Your store location" in the Seller Centre. Empty towns = no same-day delivery.
    // ---- Delivery fees ----
    // Delivery prices aren't set here. They have one source: the database's rate card, which
    // staff edit in the back office (#/staff-delivery once connected). The storefront loads it at
    // start, so the cart shows exactly what checkout charges. Free delivery, same-day towns and
    // closed days for pricing come from there too. Without a connection, the delivery fee is
    // confirmed on WhatsApp. Demo mode uses the sample card in js/catalogue-sample.js.
    delivery: {
      enabled: true,
      estimates: { town: null, province: null, country: null, world: null },   // e.g. town: [1, 2]
      sameDay: { cutoff: 11, towns: [] },
      cutoff: 14,
      leadDays: 1, daysAhead: 14, closedDays: [0],
      slots: [
        { id: 'morning', label: 'Morning (08:00–12:00)' },
        { id: 'afternoon', label: 'Afternoon (12:00–17:00)' },
        { id: 'evening', label: 'Evening (17:00–19:00)' }
      ]
    },

    // ---- Rider sign-up ----
    // open: true lets riders apply from a signed-in account (migration 028). Staff review each
    //   application, invite the rider to in-person checks and only then approve. Keep it false
    //   until the checks below are confirmed and someone is ready to run them.
    // preview: true shows the sign-up in demo mode. checks: what riders need, shown before they
    //   apply. These are proposals: confirm them (with legal advice) before opening.
    riders: {
      open: false,
      preview: true,
      checks: [
        'Be 18 or over, with a valid Zambian NRC',
        "For a motorbike, car, van or truck: a valid driving licence for it, and the vehicle's registration and insurance",
        'A police clearance certificate from the Zambia Police Service',
        'A smartphone with WhatsApp, to see deliveries and enter handover codes',
        'Two references we can call',
        'A short meeting at our office: we check your documents and show you how deliveries and handover codes work'
      ]
    },

    // ---- Seller deadlines ----
    // Hours a seller has to accept a new order, and then to hand it to the courier (or have it
    // ready to collect). Shown to sellers in the Seller Centre and to buyers on the delivery
    // times page. null = not set yet, and nothing is promised.
    sellerDeadlines: { acceptHours: null, dispatchHours: null },

    // ---- Location ----
    // Buyers set where they are (typed, or found from their device's GPS) and whether they want
    // delivery or to collect from the seller. GPS is matched on the device to the nearest town
    // below; the coordinates themselves are never stored or sent.
    // tip: the first-visit bubble pointing at the location pin in the header.
    // gpsMaxKm: further than this from every town below, GPS asks the buyer to choose a town.
    location: { gps: true, tip: true, gpsMaxKm: 120 },
    provinces: [
      ['lusaka', 'Lusaka'], ['copperbelt', 'Copperbelt'], ['central', 'Central'], ['southern', 'Southern'], ['eastern', 'Eastern'],
      ['northern', 'Northern'], ['muchinga', 'Muchinga'], ['luapula', 'Luapula'], ['northwestern', 'North-Western'], ['western', 'Western']
    ],
    // Towns: [name, province id, latitude, longitude]. Approximate town centres, for matching GPS
    // to the nearest town and for the town suggestions. Add towns freely.
    towns: [
      ['Lusaka', 'lusaka', -15.417, 28.283], ['Kafue', 'lusaka', -15.767, 28.183], ['Chongwe', 'lusaka', -15.333, 28.683], ['Chilanga', 'lusaka', -15.550, 28.267],
      ['Luangwa', 'lusaka', -15.617, 30.417],
      ['Kitwe', 'copperbelt', -12.802, 28.213], ['Ndola', 'copperbelt', -12.959, 28.637], ['Chingola', 'copperbelt', -12.529, 27.854], ['Mufulira', 'copperbelt', -12.550, 28.241],
      ['Luanshya', 'copperbelt', -13.137, 28.417], ['Kalulushi', 'copperbelt', -12.833, 28.083], ['Chililabombwe', 'copperbelt', -12.367, 27.833],
      ['Kabwe', 'central', -14.447, 28.446], ['Kapiri Mposhi', 'central', -13.967, 28.683], ['Mumbwa', 'central', -14.983, 27.067], ['Mkushi', 'central', -13.617, 29.400],
      ['Serenje', 'central', -13.233, 30.233],
      ['Livingstone', 'southern', -17.842, 25.854], ['Choma', 'southern', -16.817, 26.983], ['Mazabuka', 'southern', -15.850, 27.767], ['Monze', 'southern', -16.267, 27.483],
      ['Siavonga', 'southern', -16.533, 28.717], ['Kalomo', 'southern', -17.033, 26.483],
      ['Chipata', 'eastern', -13.633, 32.650], ['Petauke', 'eastern', -14.250, 31.333], ['Lundazi', 'eastern', -12.283, 33.167], ['Katete', 'eastern', -14.050, 32.050],
      ['Kasama', 'northern', -10.213, 31.181], ['Mbala', 'northern', -8.850, 31.367], ['Mpulungu', 'northern', -8.767, 31.117],
      ['Chinsali', 'muchinga', -10.550, 32.067], ['Mpika', 'muchinga', -11.833, 31.450], ['Nakonde', 'muchinga', -9.333, 32.750],
      ['Mansa', 'luapula', -11.200, 28.883], ['Kawambwa', 'luapula', -9.783, 29.083], ['Nchelenge', 'luapula', -9.350, 28.733],
      ['Solwezi', 'northwestern', -12.183, 26.400], ['Kabompo', 'northwestern', -13.600, 24.200], ['Zambezi', 'northwestern', -13.533, 23.100], ['Mwinilunga', 'northwestern', -11.733, 24.433],
      ['Mongu', 'western', -15.283, 23.133], ['Kaoma', 'western', -14.800, 24.800], ['Sesheke', 'western', -17.467, 24.300], ['Senanga', 'western', -16.117, 23.267]
    ],

    // ---- Orders: gifts, cancelling, saved addresses, complaints ----
    // gifts: a gift message and "leave prices out of the parcel" at checkout.
    // cancel.untilStatus: buyers can ask to cancel until this step (0 sent, 1 confirmed, 2 packed).
    // addresses: an address book in My Account, chosen from at checkout. Saved on the buyer's
    //   device for now; sync: true once accounts are on the server (supabase/migrations (orders_aftersales)).
    // complaints.replyDays: working days we promise to reply to a complaint within.
    //   sellerDashboard: true once sellers sign in on the server and can answer complaints themselves.
    // returns: the interim returns policy in the help centre. Review it with legal advice.
    orderOptions: {
      gifts: true,
      cancel: { enabled: true, untilStatus: 1 },
      addresses: { enabled: true, max: 10, sync: false },
      complaints: { enabled: true, replyDays: 2, sellerDashboard: false },
      returns: { changeOfMindDays: 7, faultyDays: 7, refundDays: 14 }
    },

    // ---- Marketplace features (js/marketplace.js) ----
    // buyerProtection: Zed Supply holds the buyer's payment until they confirm delivery (or
    //   holdDays after it arrives with no complaint open), then pays the seller. Turn on once
    //   payments go through the payment provider. preview: true shows it in demo mode.
    // payments.prompt: "Pay now" sends a mobile money prompt to the buyer's phone, through the
    //   start-payment server function. Needs api.url and a payment provider account.
    // layby: pay in instalments and collect when it's paid. depositPct: first payment (%);
    //   weeks: time to finish paying. Unpaid lay-bys are cancelled and the stock goes back.
    // pickupPoints: partner shops where buyers collect parcels:
    //   { id: 'lsk-cairo', name, partner, town, province, address, hours }
    // alerts: back-in-stock and price-drop alerts and saved searches. questions: buyers ask,
    //   sellers answer on product pages. share: share buttons on product pages.
    // staff: the back office at #/staff. It opens for staff once accounts are on the server;
    //   preview: true shows it in demo mode.
    // api: the Supabase project URL and publishable key. Both are public. Empty keeps the store
    //   on WhatsApp ordering. Never put the secret key here.
    // languages: [id, name] pairs for the language menu, which appears with two or more. Add a
    //   language only after js/lang/<id>.js has been translated and checked by a native speaker.
    buyerProtection: { enabled: false, holdDays: 3, preview: true },
    payments: { prompt: false, contractValidated: false },
    layby: { enabled: false, depositPct: 20, weeks: 8, preview: true },
    pickupPoints: [],
    alerts: true,
    questions: true,
    share: true,
    staff: { preview: true },
    api: { enabled: true, url: 'https://yawdxuuwwtbolyajiqak.supabase.co', key: 'sb_publishable_uHbe44eiHua406fsBsfvng_PmAa7U-0' }, // STAGING project only. Never copy this line to main.
    languages: [['en', 'English']],

    whatsapp: '260979050042',

    // ---- How customers can pay ----
    // Shown in the cart (customer picks one; it's added to the WhatsApp order), on
    // product pages, in the footer and in the help centre. Set enabled: false to hide
    // one. Never publish merchant codes or till numbers here: payment instructions are
    // sent on WhatsApp after the order is confirmed. Customers approve the payment on
    // their own phone; Zed Supply never asks for a PIN.
    //
    // kind: 'mobile' (mobile money), 'bank' (bank transfer or bank app), 'card' (a secure
    // payment link from a licensed payment provider) or 'cash' (cash on delivery).
    // note: one line for buyers, shown at checkout and in the help centre.
    // The bank, card and cash methods are off until their accounts are open: switch one on
    // with enabled: true. preview: true shows it in demo mode (?demo=1) so it can be tried first.
    // Cards: Zed Supply never takes card numbers. Open an account with a payment provider
    // licensed by the Bank of Zambia, then send buyers its secure payment link on WhatsApp;
    // name the provider in `provider` so the help centre and privacy policy can say who it is.
    // Only list card networks the provider account actually accepts.
    paymentMethods: [
      { id: 'mtn', name: 'MTN MoMo', kind: 'mobile', colour: '#FFCB05', enabled: true },
      { id: 'airtel', name: 'Airtel Money', kind: 'mobile', colour: '#E4002B', enabled: true },
      { id: 'zamtel', name: 'Zamtel Mobile Money', kind: 'mobile', colour: '#00A651', enabled: true },
      { id: 'bank', name: 'Bank transfer', kind: 'bank', colour: '#0057AE', enabled: false, preview: true,
        note: 'Pay from your bank app, internet banking or at a branch. We send our account details on WhatsApp.' },
      { id: 'card', name: 'Visa or Mastercard', kind: 'card', colour: '#E2A93A', enabled: false, preview: true,
        networks: ['Visa', 'Mastercard'], provider: '[PAYMENT PROVIDER]',
        note: 'Pay on our payment provider\'s secure page. We send you the link on WhatsApp.' },
      { id: 'cod', name: 'Cash on delivery', kind: 'cash', colour: '#198A00', enabled: false, preview: true,
        note: 'Pay the rider in cash when your order arrives, where available. We confirm on WhatsApp.',
        // Limits, as other marketplaces use: orders up to maxZMW, for buyers who have received an order before
        maxZMW: 1500, afterFirstOrder: true }
    ],

    // ---- Mobile apps ----
    // Paste each store's full https:// address once the app is published. The footer
    // buttons then link to it; until then they show "Coming soon".
    apps: { ios: '', android: '', huawei: '' },

    // ---- Courier options ----
    // The courier list (ZICTA's licensed operators, plus details for well-known couriers)
    // lives in js/couriers.js. Set this to false to hide courier choices everywhere.
    couriersEnabled: true,

    // ---- Festive periods ----
    // Each period shows a bar above the header and the first homepage banner slide
    // on its dates, every year. Only one runs at a time: if two would overlap, the
    // one that starts later begins the day after the other ends.
    // Fixed dates are month-day; day is the date the bar counts down to.
    // Moveable dates are worked out each year:
    //   easter:      two weeks before Easter Sunday, to Easter Monday
    //   farmers:     the week before Farmers' Day (first Monday of August), to the day
    //   blackfriday: Monday to Cyber Monday around Black Friday (the day after the
    //                fourth Thursday of November). Christmas starts after it ends.
    // Independence also turns on the Zambian flag theme (Independence Day 24 October 1964).
    // Set enabled: false on a period to skip it. Preview one on any date with
    // ?theme=christmas (or easter, independence...); ?theme=off hides them all.
    // Swap image and imageMobile together to change that season's banner artwork.
    // Copy and buttons remain HTML; removing the paths uses the lightweight artwork.
    // text (optional) replaces the banner's standard line for that season.
    // caption (optional) replaces the small note under the button; captionUrl turns it into a
    // link. Only link to a page you have opened and checked yourself.
    // slides (optional): several banners for one period, shown one after the other at the
    // start of the slideshow. Each takes image, imageMobile and optional title, text, caption.
    festive: {
      enabled: true,
      independenceYear: 1964,
      periods: [
        { id: 'school', start: '01-02', end: '01-20', image: 'assets/banners/seasons/school-wide.webp', imageMobile: 'assets/banners/seasons/school-mobile.webp' }, // adjust to confirmed term dates
        { id: 'valentines', start: '02-01', end: '02-14', day: '02-14', image: 'assets/banners/seasons/valentines-wide.webp', imageMobile: 'assets/banners/seasons/valentines-mobile.webp' },
        { id: 'easter', rule: 'easter', image: 'assets/banners/seasons/easter-wide.webp', imageMobile: 'assets/banners/seasons/easter-mobile.webp' },
        { id: 'farmers', rule: 'farmers', image: 'assets/banners/seasons/farmers-wide.webp', imageMobile: 'assets/banners/seasons/farmers-mobile.webp' },
        { id: 'independence', start: '10-01', end: '10-31', day: '10-24', slides: [
          { image: 'assets/banners/seasons/freedom-statue-wide.webp', imageMobile: 'assets/banners/seasons/freedom-statue-mobile.webp', text: 'Honouring our freedom fighters. Celebrating the Zambia we build together.', caption: 'Illustration inspired by the Freedom Statue, Lusaka · Honouring Zambia\'s freedom fighters' },
          { image: 'assets/banners/seasons/independence-wide.webp', imageMobile: 'assets/banners/seasons/independence-mobile.webp', title: 'Proudly Zambian. Proudly local.' }
        ] },
        { id: 'blackfriday', rule: 'blackfriday', image: 'assets/banners/seasons/blackfriday-wide.webp', imageMobile: 'assets/banners/seasons/blackfriday-mobile.webp' },
        { id: 'christmas', start: '12-01', end: '12-25', day: '12-25', image: 'assets/banners/seasons/christmas-wide.webp', imageMobile: 'assets/banners/seasons/christmas-mobile.webp' },
        { id: 'newyear', start: '12-26', end: '01-01', day: '01-01' }
      ]
    }
  },

  /* Homepage advertising banner (carousel). Slides appear in this order, followed by
     every live seller promotion (sellers can upload a banner image in the Seller Centre).

     Two kinds of slide:
     - Image advert: set image (desktop, 1600×500) and imageMobile (phones, 800×640),
       plus alt text describing the advert. Leave title empty: the artwork carries the words.
       Put files in assets/banners/ as JPEG, under 150KB each.
     - Designed slide: fill in title, text, cta and colours. art is optional artwork.
       photo: true adds an image behind the HTML copy. curated: true uses the new
       collection layout, with 1600×500 desktop and 800×900 mobile artwork.
       categories lists the department IDs a collection shows; on wide screens each one
       appears on the slide as a link to that category.
     link: where the slide goes, e.g. '#/promo/P2', '#/dept/solar', '#/sell' */
  banners: [
    { id: 'welcome', label: "Zambia's marketplace", title: 'Everything Within Reach', text: 'Discover everyday favourites and business essentials from Zambian sellers, priced in Kwacha.', cta: 'Explore categories', link: '#/departments', colours: ['#0A2A66', '#0057AE'], art: 'logo', photo: true, image: 'assets/banners/alternatives/marketplace-3d.webp', imageMobile: 'assets/banners/alternatives/marketplace-3d-mobile.webp' },
    { id: 'everyday-collection', label: 'Home, family & everyday living', title: 'Little comforts. More possibilities.', text: 'Explore fashion, home and kitchen, baby and kids, and everyday essentials.', cta: 'Explore everyday living', link: '#/departments', categories: ['womens', 'salaula', 'home', 'baby', 'essentials'], colours: ['#0A2A66', '#0057AE'], photo: true, curated: true, image: 'assets/banners/collections/everyday-wide.webp', imageMobile: 'assets/banners/collections/everyday-mobile.webp' },
    { id: 'connected-collection', label: 'Tech, power, motoring & wellbeing', title: 'Keep life moving', text: 'Discover tech and gadgets, solar power, car accessories, and fitness essentials.', cta: 'Explore the collection', link: '#/departments', categories: ['tech', 'solar', 'auto', 'sports'], colours: ['#071D47', '#0E7C86'], photo: true, curated: true, image: 'assets/banners/collections/connected-wide.webp', imageMobile: 'assets/banners/collections/connected-mobile.webp' },
    { id: 'enterprise-collection', label: 'Work, build & grow', title: 'Equip your next big step', text: 'Browse business equipment, office and school supplies, tools and hardware, and farming essentials.', cta: 'Explore work & farming', link: '#/departments', categories: ['business', 'office', 'hardware', 'agri'], colours: ['#0A2A66', '#0057AE'], photo: true, curated: true, image: 'assets/banners/collections/enterprise-wide.webp', imageMobile: 'assets/banners/collections/enterprise-mobile.webp' },
    { id: 'world', label: 'Coming soon', title: 'A world of possibility', text: 'Shop from China and beyond, with landed costs in Kwacha. Opening once supplier agreements are in place.', cta: 'Discover Shop the World', link: '#/world', colours: ['#071D47', '#0E7C86'], photo: true, image: 'assets/banners/alternatives/world-3d.webp', imageMobile: 'assets/banners/alternatives/world-3d-mobile.webp', art: '<img src=\"assets/icons/world.svg\" alt=\"\">' }
  ],

  /* Departments and their subcategories, modelled on Amazon.com's departments, plus four that
     matter in Zambia and Amazon doesn't have (solar, agriculture, office and school, groceries).
     Link to one with index.html#/dept/<id>, and to a subcategory with #/dept/<id>?sub=<sub id>.
       short:    the short name for menus, the search box and buttons
       group:    the heading it sits under in All categories and the menu
       featured: shown in "Shop by category" on the homepage (the rest are under See all)
       note:     a line shown on the department page and in the seller form, e.g. what can't be sold there
       art3d:    true when assets/categories-3d/<id>.webp exists, or another artwork's name to
                 borrow it (e.g. 'fashion'); otherwise the line icon
                 assets/icons/<id>.svg is used. Add 3D artwork later and set this to true.
       page:     the folder name of its published catalogue page, shop/departments/<page>/,
                 when it should differ from the id. Industrial & Scientific uses 'enterprise',
                 because the private Business/ folder rule in .gitignore also matches 'business'.
       subs:     [id, name] pairs. Products set `sub` to one of these ids. Ids never change once
                 products use them; rename the name freely. */
  departmentGroups: [
    ['tech-group', 'Electronics & technology'], ['fashion-group', 'Fashion, beauty & travel'], ['home-group', 'Home, tools & power'],
    ['family-group', 'Family, health & pets'], ['leisure-group', 'Sports, toys & motoring'], ['work-group', 'Business, farming & school'], ['food-group', 'Food & essentials']
  ],
  departments: [
    { id: 'tech', name: 'Electronics', short: 'Electronics', group: 'tech-group', featured: true, art3d: true, subs: [
      ['phones', 'Mobile Phones & Accessories'], ['headphones', 'Headphones & Earbuds'], ['audio', 'Speakers & Home Audio'], ['cameras', 'Cameras & Photo'],
      ['wearables', 'Smartwatches & Wearables'], ['power', 'Power Banks & Chargers'], ['car-electronics', 'Car Electronics & GPS'], ['office-electronics', 'Office Electronics'],
      ['security', 'Security & Surveillance'], ['projectors', 'Projectors'], ['ereaders', 'eReaders & Accessories'], ['accessories', 'Cables, Batteries & Accessories']] },
    { id: 'computers', name: 'Computers & Accessories', short: 'Computers', group: 'tech-group', art3d: true, subs: [
      ['laptops', 'Laptops'], ['desktops', 'Desktops & All-in-ones'], ['tablets', 'Tablets & Accessories'], ['monitors', 'Monitors'],
      ['components', 'Computer Components'], ['storage', 'Data Storage'], ['networking', 'Networking & Wi-Fi'], ['printers', 'Printers, Scanners & Ink'],
      ['peripherals', 'Keyboards, Mice & Peripherals'], ['laptop-accessories', 'Laptop Bags & Accessories'], ['ups', 'UPS & Power Protection'], ['software', 'Software']] },
    { id: 'smarthome', name: 'Smart Home', short: 'Smart Home', group: 'tech-group', art3d: true, subs: [
      ['lighting', 'Smart Lighting'], ['locks', 'Smart Locks & Entry'], ['cameras', 'Security Cameras & Systems'], ['plugs', 'Smart Plugs & Outlets'],
      ['climate', 'Heating & Cooling'], ['sensors', 'Detectors & Sensors'], ['hubs', 'Voice Assistants & Hubs'], ['entertainment', 'Home Entertainment'],
      ['kitchen', 'Smart Kitchen'], ['cleaning', 'Robot Vacuums & Mops'], ['garden', 'Lawn & Garden'], ['wifi', 'Wi-Fi & Mesh Networking']] },
    { id: 'tv', name: 'Television & Video', short: 'Television', group: 'tech-group', art3d: true, subs: [
      ['tvs', 'Televisions'], ['streaming', 'Streaming Devices'], ['satellite', 'Satellite Dishes & Decoders'], ['soundbars', 'Soundbars & Home Theatre'],
      ['projectors', 'Projectors & Screens'], ['mounts', 'TV Mounts & Stands'], ['antennas', 'Antennas'], ['remotes', 'Remotes & TV Accessories'],
      ['players', 'Blu-ray & DVD Players'], ['cables', 'AV Cables & Adapters']] },
    { id: 'games', name: 'Video Games', short: 'Video Games', group: 'tech-group', art3d: true, subs: [
      ['playstation', 'PlayStation'], ['xbox', 'Xbox'], ['nintendo', 'Nintendo Switch'], ['pc', 'PC Gaming'], ['vr', 'Virtual Reality'],
      ['controllers', 'Controllers & Gamepads'], ['headsets', 'Gaming Headsets'], ['chairs', 'Gaming Chairs & Desks'], ['retro', 'Retro Gaming'], ['credit', 'Gift Cards & Game Credit']] },

    { id: 'womens', name: 'Women\'s Fashion', short: 'Women', group: 'fashion-group', featured: true, art3d: 'fashion', subs: [
      ['clothing', 'Clothing'], ['shoes', 'Shoes'], ['jewellery', 'Jewellery'], ['watches', 'Watches'], ['handbags', 'Handbags & Wallets'],
      ['accessories', 'Accessories'], ['traditional', 'Chitenge & African Prints'], ['sportswear', 'Activewear']] },
    { id: 'mens', name: 'Men\'s Fashion', short: 'Men', group: 'fashion-group', featured: true, art3d: true, subs: [
      ['clothing', 'Clothing'], ['shoes', 'Shoes'], ['jewellery', 'Jewellery'], ['watches', 'Watches'], ['accessories', 'Accessories'],
      ['traditional', 'African Prints & Traditional Wear'], ['sportswear', 'Activewear']] },
    { id: 'girls', name: 'Girls\' Fashion', short: 'Girls', group: 'fashion-group', art3d: true, subs: [
      ['clothing', 'Clothing'], ['shoes', 'Shoes'], ['jewellery', 'Jewellery'], ['watches', 'Watches'], ['accessories', 'Accessories'], ['uniforms', 'School Uniforms']] },
    { id: 'boys', name: 'Boys\' Fashion', short: 'Boys', group: 'fashion-group', art3d: true, subs: [
      ['clothing', 'Clothing'], ['shoes', 'Shoes'], ['jewellery', 'Jewellery'], ['watches', 'Watches'], ['accessories', 'Accessories'], ['uniforms', 'School Uniforms']] },
    { id: 'salaula', name: 'Thrift (Salaula) Clothing', short: 'Thrift (Salaula)', group: 'fashion-group', featured: true, art3d: true, subs: [
      ['womens', 'Women\'s Pre-owned Clothing'], ['mens', 'Men\'s Pre-owned Clothing'], ['kids', 'Children\'s Pre-owned Clothing'], ['bundles', 'Clothing Bundles']] },
    { id: 'beauty', name: 'Beauty & Personal Care', short: 'Beauty', group: 'fashion-group', featured: true, art3d: true, subs: [
      ['makeup', 'Makeup'], ['skincare', 'Skin Care'], ['haircare', 'Hair Care'], ['hair-extensions', 'Wigs, Braids & Hair Extensions'], ['fragrance', 'Fragrance'],
      ['nails', 'Foot, Hand & Nail Care'], ['tools', 'Beauty Tools & Accessories'], ['shave', 'Shaving & Hair Removal'], ['personal', 'Personal Care'], ['oral', 'Oral Care']] },
    { id: 'luggage', name: 'Luggage & Travel', short: 'Luggage', group: 'fashion-group', art3d: true, subs: [
      ['suitcases', 'Suitcases'], ['carry-on', 'Carry-ons'], ['sets', 'Luggage Sets'], ['backpacks', 'Backpacks'], ['laptop-bags', 'Laptop Bags'],
      ['duffels', 'Duffel Bags'], ['totes', 'Travel Totes'], ['garment', 'Garment Bags'], ['messenger', 'Messenger Bags'], ['kids', 'Kids\' Luggage'],
      ['umbrellas', 'Umbrellas'], ['accessories', 'Travel Accessories']] },

    { id: 'home', name: 'Home & Kitchen', short: 'Home & Kitchen', group: 'home-group', featured: true, art3d: true, subs: [
      ['kitchen', 'Kitchen & Dining'], ['small-appliances', 'Small Appliances'], ['bedding', 'Bedding'], ['bath', 'Bath'], ['furniture', 'Furniture'],
      ['decor', 'Home Décor'], ['wall-art', 'Wall Art'], ['lighting', 'Lighting & Ceiling Fans'], ['seasonal', 'Seasonal Décor'], ['party', 'Event & Party Supplies'],
      ['climate', 'Heating, Cooling & Air Quality'], ['irons', 'Irons & Steamers'], ['vacuums', 'Vacuums & Floor Care'], ['storage', 'Storage & Organisation'],
      ['cleaning', 'Cleaning Supplies'], ['kids-home', 'Kids\' Home Store']] },
    { id: 'hardware', name: 'Tools & Home Improvement', short: 'Tools & DIY', group: 'home-group', featured: true, art3d: true, subs: [
      ['appliances', 'Large Appliances'], ['building', 'Building Supplies'], ['electrical', 'Electrical'], ['hardware', 'Hardware'], ['fixtures', 'Kitchen & Bath Fixtures'],
      ['bulbs', 'Light Bulbs'], ['lighting', 'Lighting & Ceiling Fans'], ['measuring', 'Measuring & Layout Tools'], ['paint', 'Paint & Wall Treatments'],
      ['tools', 'Power & Hand Tools'], ['plumbing', 'Plumbing'], ['security', 'Safety & Security'], ['storage', 'Storage & Garage Organisation'],
      ['welding', 'Welding & Soldering'], ['garden', 'Garden & Outdoor']] },
    { id: 'solar', name: 'Solar, Power & Energy', short: 'Solar & Power', group: 'home-group', featured: true, art3d: true, subs: [
      ['panels', 'Solar Panels'], ['kits', 'Solar Home Kits'], ['batteries', 'Batteries & Power Stations'], ['inverters', 'Inverters & Charge Controllers'],
      ['lights', 'Solar Lights & Lanterns'], ['generators', 'Generators'], ['ups', 'UPS & Surge Protection'], ['water-heating', 'Solar Geysers & Water Heating'],
      ['pumps', 'Solar Water Pumps'], ['installation', 'Cables, Mounts & Installation'], ['cooking', 'Gas & Clean Cooking']] },
    { id: 'arts', name: 'Arts & Crafts', short: 'Arts & Crafts', group: 'home-group', art3d: true, subs: [
      ['painting', 'Painting, Drawing & Art Supplies'], ['beading', 'Beading & Jewellery Making'], ['crafting', 'Crafting'], ['fabric', 'Fabric & Chitenge'],
      ['knitting', 'Knitting & Crochet'], ['needlework', 'Needlework & Embroidery'], ['sewing', 'Sewing'], ['scrapbooking', 'Scrapbooking & Stamping'],
      ['party', 'Party Decorations & Supplies'], ['gift-wrap', 'Gift Wrapping'], ['storage', 'Craft Storage']] },

    { id: 'baby', name: 'Baby', short: 'Baby', group: 'family-group', featured: true, art3d: true, subs: [
      ['activity', 'Activity & Entertainment'], ['apparel', 'Baby Clothing & Accessories'], ['toys', 'Baby & Toddler Toys'], ['care', 'Baby Care'],
      ['car-seats', 'Car Seats & Accessories'], ['nappies', 'Nappies & Changing'], ['feeding', 'Feeding'], ['gifts', 'Baby Gifts'], ['nursery', 'Nursery'],
      ['travel', 'Prams & Travel Gear'], ['maternity', 'Pregnancy & Maternity'], ['potty', 'Potty Training'], ['safety', 'Baby Safety']] },
    { id: 'health', name: 'Health & Household', short: 'Health & Household', group: 'family-group', featured: true, art3d: true,
      note: 'Medicines, prescription or over the counter, are not sold on Zed Supply.', subs: [
      ['healthcare', 'First Aid & Health Monitors'], ['medical', 'Medical Equipment & Mobility Aids'], ['vitamins', 'Vitamins & Supplements'], ['sports-nutrition', 'Sports Nutrition'],
      ['personal', 'Personal Care'], ['oral', 'Oral Care'], ['vision', 'Vision Care'], ['baby-child', 'Baby & Child Care'], ['household', 'Household Supplies'],
      ['wellness', 'Wellness & Relaxation']] },
    { id: 'pets', name: 'Pet Supplies', short: 'Pets', group: 'family-group', art3d: true, subs: [
      ['dogs', 'Dogs'], ['cats', 'Cats'], ['fish', 'Fish & Aquatic Pets'], ['birds', 'Birds'], ['small', 'Small Animals'], ['reptiles', 'Reptiles & Amphibians'], ['horses', 'Horses']] },

    { id: 'toys', name: 'Toys & Games', short: 'Toys', group: 'leisure-group', featured: true, art3d: true, subs: [
      ['action', 'Action Figures & Statues'], ['arts', 'Arts & Crafts for Kids'], ['baby', 'Baby & Toddler Toys'], ['building', 'Building Toys'], ['dolls', 'Dolls & Accessories'],
      ['pretend', 'Dress Up & Pretend Play'], ['electronics', 'Kids\' Electronics'], ['games', 'Board Games & Cards'], ['hobbies', 'Hobbies'], ['learning', 'Learning & Education'],
      ['party', 'Party Supplies'], ['puzzles', 'Puzzles'], ['outdoor', 'Sports & Outdoor Play'], ['plush', 'Stuffed Animals & Plush'], ['rc', 'Remote Control & Play Vehicles'],
      ['ride-ons', 'Tricycles, Scooters & Ride-ons']] },
    { id: 'sports', name: 'Sports & Outdoors', short: 'Sports', group: 'leisure-group', art3d: true, subs: [
      ['fitness', 'Exercise & Fitness'], ['team', 'Team Sports'], ['racquet', 'Racquet Sports'], ['golf', 'Golf'], ['cycling', 'Cycling'], ['camping', 'Camping & Hiking'],
      ['fishing', 'Fishing'], ['water', 'Water Sports'], ['sportswear', 'Sports Clothing & Shoes'], ['leisure', 'Leisure Sports & Game Room'], ['fan', 'Fan Shop']] },
    { id: 'auto', name: 'Automotive', short: 'Automotive', group: 'leisure-group', featured: true, art3d: true, subs: [
      ['car-care', 'Car Care'], ['electronics', 'Car Electronics & Accessories'], ['exterior', 'Exterior Accessories'], ['interior', 'Interior Accessories'],
      ['lights', 'Lights & Lighting'], ['motorcycle', 'Motorcycle & Powersports'], ['oils', 'Oils & Fluids'], ['paint', 'Paint & Paint Supplies'],
      ['performance', 'Performance Parts'], ['parts', 'Replacement Parts'], ['tyres', 'Tyres & Wheels'], ['tools', 'Tools & Equipment'], ['heavy', 'Heavy Duty & Commercial Vehicles']] },

    { id: 'business', page: 'enterprise', name: 'Industrial & Scientific', short: 'Industrial', group: 'work-group', art3d: true, subs: [
      ['small-business', 'Small Business & Manufacturing Equipment'], ['food-service', 'Food Service Equipment & Supplies'], ['packaging', 'Packaging & Shipping Supplies'],
      ['retail', 'Retail Store Fixtures & Equipment'], ['safety', 'Safety Equipment & PPE'], ['janitorial', 'Janitorial & Sanitation'], ['power-tools', 'Industrial Power & Hand Tools'],
      ['electrical', 'Industrial Electrical'], ['plumbing', 'Hydraulics, Pneumatics & Plumbing'], ['fasteners', 'Fasteners'], ['hardware', 'Industrial Hardware'],
      ['abrasives', 'Abrasives & Finishing'], ['cutting', 'Cutting Tools'], ['filtration', 'Filtration'], ['material-handling', 'Material Handling'],
      ['tapes', 'Tapes, Adhesives & Sealants'], ['test', 'Test, Measure & Inspect'], ['lab', 'Lab & Scientific'], ['science-ed', 'Science Education'],
      ['medical-dental', 'Professional Medical & Dental Equipment'], ['raw', 'Raw Materials']] },
    { id: 'agri', name: 'Agriculture & Farming', short: 'Agriculture', group: 'work-group', art3d: true,
      note: 'Veterinary medicines are not sold on Zed Supply.', subs: [
      ['seeds', 'Seeds & Seedlings'], ['fertiliser', 'Fertilisers'], ['crop', 'Crop Protection'], ['irrigation', 'Irrigation & Water'], ['tools', 'Farm Tools & Equipment'],
      ['poultry', 'Poultry Equipment & Supplies'], ['livestock', 'Livestock Equipment & Supplies'], ['feed', 'Animal Feed'], ['storage', 'Grain Storage & Processing'],
      ['machinery', 'Tractors & Machinery Parts'], ['aquaculture', 'Fish Farming']] },
    { id: 'office', name: 'Office, School & Stationery', short: 'Office & School', group: 'work-group', art3d: true, subs: [
      ['paper', 'Paper & Notebooks'], ['writing', 'Pens & Writing'], ['school', 'School Supplies'], ['furniture', 'Office Furniture'], ['electronics', 'Calculators & Office Electronics'],
      ['printing', 'Ink, Toner & Printing'], ['filing', 'Filing & Organisation'], ['presentation', 'Boards & Presentation'], ['mailing', 'Mailing & Shipping'], ['breakroom', 'Breakroom Supplies']] },

    { id: 'essentials', name: 'Grocery & Everyday Essentials', short: 'Grocery & Essentials', group: 'food-group', featured: true, art3d: true, subs: [
      ['staples', 'Mealie Meal, Rice & Staples'], ['cooking', 'Cooking Oil & Ingredients'], ['beverages', 'Drinks & Beverages'], ['snacks', 'Snacks & Sweets'],
      ['breakfast', 'Breakfast & Cereals'], ['canned', 'Canned & Packaged Food'], ['household', 'Household & Cleaning Essentials'], ['toiletries', 'Toiletries'],
      ['baby', 'Baby Essentials'], ['bulk', 'Bulk & Wholesale Packs']] }
  ],

  /* Listing templates: the extra fields the seller form shows for each department.
     fields: any of 'colour', 'size', 'ageRange', 'inBox', 'manufacturer', 'specs',
     'condition', 'features'. Sellers can enable other relevant fields themselves.
     sizeUnits: the units in the size dropdown, first is the default. Leave it empty for
     letter or shoe sizes typed by the seller. specs: suggested specification names. */
  attributeTemplates: {
    tech:       { fields: ['colour', 'size', 'inBox', 'manufacturer', 'specs', 'condition', 'features'], sizeUnits: ['gb', 'tb', 'mah', 'in'], specs: ['Model', 'Battery', 'Storage', 'Compatibility', 'Warranty'] },
    solar:      { fields: ['size', 'inBox', 'manufacturer', 'specs', 'condition'], sizeUnits: ['w', 'kw', 'wh', 'kwh', 'ah', 'v'], specs: ['Panel output', 'Battery capacity', 'Battery type', 'Warranty', 'Installation'] },
    computers:  { fields: ['colour', 'size', 'inBox', 'manufacturer', 'specs', 'condition', 'features'], sizeUnits: ['gb', 'tb', 'in'], specs: ['Model', 'Processor', 'Memory (RAM)', 'Storage', 'Screen size', 'Operating system', 'Warranty'] },
    smarthome:  { fields: ['colour', 'inBox', 'manufacturer', 'specs', 'features'], specs: ['Works with', 'Connection (Wi-Fi, Bluetooth, Zigbee)', 'Power', 'Warranty'] },
    tv:         { fields: ['size', 'inBox', 'manufacturer', 'specs', 'condition', 'features'], sizeUnits: ['in', 'cm'], specs: ['Model', 'Resolution', 'Smart platform', 'Ports', 'Warranty'] },
    games:      { fields: ['colour', 'size', 'ageRange', 'inBox', 'manufacturer', 'specs', 'condition'], sizeUnits: ['gb', 'tb'], specs: ['Platform', 'Age rating', 'Region', 'Players'] },
    womens:     { fields: ['colour', 'size', 'specs', 'features'], sizeUnits: [], specs: ['Material', 'Care instructions', 'Fit'] },
    salaula:    { fields: ['condition', 'colour', 'size', 'ageRange', 'specs', 'features'], sizeUnits: [], specs: ['Material', 'Care instructions', 'Fit', 'Measurements', 'Pieces included'] },
    mens:       { fields: ['colour', 'size', 'specs', 'features'], sizeUnits: [], specs: ['Material', 'Care instructions', 'Fit'] },
    girls:      { fields: ['colour', 'size', 'ageRange', 'specs'], sizeUnits: [], specs: ['Material', 'Care instructions', 'Age'] },
    boys:       { fields: ['colour', 'size', 'ageRange', 'specs'], sizeUnits: [], specs: ['Material', 'Care instructions', 'Age'] },
    beauty:     { fields: ['colour', 'size', 'ageRange', 'manufacturer', 'specs'], sizeUnits: ['ml', 'g', 'l'], specs: ['Skin or hair type', 'Ingredients', 'Best before / expiry'] },
    luggage:    { fields: ['colour', 'size', 'specs', 'features'], sizeUnits: ['l', 'cm', 'in', 'kg'], specs: ['Dimensions', 'Weight', 'Material', 'Wheels', 'Lock'] },
    arts:       { fields: ['colour', 'size', 'ageRange', 'specs'], sizeUnits: ['ml', 'm', 'cm', 'g'], specs: ['Material', 'Pack size'] },
    pets:       { fields: ['size', 'manufacturer', 'specs'], sizeUnits: ['kg', 'g', 'l'], specs: ['Pet', 'Life stage', 'Ingredients', 'Best before / expiry'] },
    toys:       { fields: ['colour', 'ageRange', 'inBox', 'manufacturer', 'specs', 'features'], specs: ['Recommended age', 'Batteries needed', 'Safety standard', 'Pieces'] },
    sports:     { fields: ['colour', 'size', 'ageRange', 'manufacturer', 'specs'], sizeUnits: ['kg', 'cm', 'm'], specs: ['Sport', 'Material', 'Weight'] },
    home:       { fields: ['colour', 'size', 'inBox', 'specs'], sizeUnits: ['l', 'ml', 'cm'], specs: ['Material', 'Power', 'Warranty'] },
    business:   { fields: ['inBox', 'manufacturer', 'specs', 'condition'], specs: ['Power', 'Output', 'Warranty'] },
    office:     { fields: ['colour', 'size', 'ageRange', 'specs'], sizeUnits: ['cm', 'mm'], specs: ['Pack size'] },
    agri:       { fields: ['size', 'manufacturer', 'specs'], sizeUnits: ['kg', 'g', 'l', 'ml'], specs: ['Crop or use', 'Active ingredient', 'Best before / expiry', 'Storage instructions'] },
    auto:       { fields: ['inBox', 'manufacturer', 'specs', 'condition'], specs: ['Fits (make, model, year)', 'Part number', 'Warranty'] },
    hardware:   { fields: ['size', 'inBox', 'specs', 'condition'], sizeUnits: ['mm', 'cm', 'm', 'kg', 'l', 'w', 'v'], specs: ['Material', 'Power', 'Warranty'] },
    baby:       { fields: ['colour', 'size', 'ageRange', 'inBox', 'specs'], sizeUnits: [], specs: ['Material', 'Safety standard', 'Recommended age'] },
    health:     { fields: ['size', 'ageRange', 'inBox', 'specs'], sizeUnits: ['ml', 'g', 'l', 'kg'], specs: ['Ingredients', 'Best before / expiry', 'Storage instructions'] },
    essentials: { fields: ['size', 'specs'], sizeUnits: ['l', 'ml', 'kg', 'g'], specs: ['Pack size', 'Ingredients', 'Best before / expiry', 'Storage instructions'] }
  },

  // Seasons sellers can choose for a promotion. noticeArt is the small, branded artwork for the site-wide notice.
  seasons: [
    { id: 'christmas', name: 'Christmas & festive season', colours: ['#8A1022', '#C8102E'], noticeArt: 'assets/banners/notices/christmas.webp' },
    { id: 'blackfriday', name: 'Black Friday', colours: ['#111827', '#374151'], noticeArt: 'assets/banners/notices/blackfriday.webp' },
    { id: 'school', name: 'Back to school', colours: ['#0A2A66', '#0B6E99'], noticeArt: 'assets/banners/notices/school.webp' },
    { id: 'easter', name: 'Easter', colours: ['#5B21B6', '#7C3AED'], noticeArt: 'assets/banners/notices/easter.webp' },
    { id: 'valentines', name: "Valentine's Day", colours: ['#9D174D', '#BE185D'], noticeArt: 'assets/banners/notices/valentines.webp' },
    { id: 'independence', name: 'Independence Day', colours: ['#0F5E1A', '#137200'], noticeArt: 'assets/banners/notices/independence.webp' },
    { id: 'farmers', name: "Farmers' Day", colours: ['#2F4A10', '#3F6212'], noticeArt: 'assets/banners/notices/farmers.webp' },
    { id: 'newyear', name: 'New Year', colours: ['#0B3A85', '#087E82'], noticeArt: 'assets/banners/notices/newyear.webp' },
    { id: 'own', name: "Seller's own promotion", colours: ['#0A2A66', '#0057AE'], noticeArt: 'assets/banners/notices/own.webp' }
  ],

  /* ---- Live store content ----
     Empty until real sellers and products are confirmed. Each section of the store
     shows a friendly "coming soon / request it on WhatsApp" message while empty.
     Demo content lives in js/catalogue-sample.js (view it with ?demo=1);
     copy an entry from there as a starting point for a real one. */

  /* Registered sellers: { id, name, city, verified, about, colours: [a, b], couriers: ['zampost', ...]
     (optional, courier ids from js/couriers.js), and optionally:
       location: where the stock is, which decides delivery estimates and "near you":
         { town: 'Lusaka', area: 'Cairo Road',
           collection: { enabled: true, address: 'Shop 4, Cairo Road', hours: 'Mon–Sat 08:00–17:00' },
           deliversTo: 'all' or province ids such as ['lusaka', 'central'] }
         Without a location, city is used and the seller is taken to deliver everywhere.
     Sellers can also set this in the Seller Centre (saved in their browser until accounts launch). */
  sellers: [],

  /* Brand stores: { id, name, tagline, colours: [a, b], featured, logo }
     featured: true puts the brand first in the Featured brands strip under the banner.
     logo (optional): authentic square brand image, 80×80, in assets/brands/.
     category (optional): department ID for the 3D artwork when no logo is supplied.
     Never substitute an invented logo for a real business identity. */
  brands: [],

  /* Products
     { id, title, category, seller, brand, priceZMW, wasZMW (optional, only for a
       genuine previous price), stock: 'in' | 'low' | 'request', image, alt, tags,
       description, reviews: [], and optionally: }
       sub:    the subcategory id within the department, e.g. category: 'tech', sub: 'phones'.
               See departments above for each department's subcategories.
       sales:  units sold per month from confirmed WhatsApp orders, e.g. { '2026-10': 14, '2026-09': 9 }.
               Drives Trending now and the monthly Top picks, so keep this and last month up to date.
       match:  the same word for the same item from different sellers, e.g. 'solar-lantern-led'.
               Buyers then see "Also sold by" and can compare the sellers side by side.
       added:  date first listed, 'YYYY-MM-DD'. New listings get a small lift in Trending.
       deal:   { price, reason, ends } a lower price for a limited time. reason is one of
               'reduced', 'clearance', 'limited', 'bundle', 'seasonal'; ends is 'YYYY-MM-DD' or ''.
       attributes: the item's specifications. Every part is optional.
               condition:    'new' | 'open_box' | 'refurbished' | 'used'; omit if unknown.
               conditionNotes: description of wear, repairs or packaging; required unless new.
               features:     up to eight strings, 160 characters each, displayed as feature bullets.
               size:         { value: 1.7, unit: 'l' }  one size only. Units: 'ml', 'cl', 'l', 'g', 'kg', 'oz', 'lb', 'mm', 'cm', 'm', 'in', 'ft',
                             'mb', 'gb', 'tb' (storage), 'mah', 'ah' (battery), 'w', 'kw' (power), 'wh', 'kwh' (energy), 'v'
               ageRange:     ['kid', 'teen']            any of 'infant', 'kid', 'teen', 'adult', 'senior'
               manufacturer: 'Maker name'               only when it differs from the brand store
               specs:        { 'Battery': '20,000 mAh', 'Warranty': '12 months' }
       options: the choices a buyer makes. Each one becomes a column in the variants.
               colour: [{ name: 'Black', hex: '#1F2937' }]   hex must match the real item
               size:   ['S', 'M', 'L']  or measured: [{ value: 500, unit: 'ml' }, { value: 1, unit: 'l' }]
               extra: [{ key: 'custom_storage', name: 'Storage', values: ['128 GB', '256 GB'] }]
               Up to two extra axes; stable keys start custom_. Max 256 total combinations.
               Variation rows and buyer selections carry these keys, e.g. custom_storage: '128 GB'.
               Different brands are separate products, not variants of the same item.
       variants: needed when options are set; one row per combination.
               [{ sku: 'ZS-L008-WHT-42', colour: 'White', size: '42', stock: 3, priceZMW: 760 }]
               colour and size use the option's name or label ('500 ml'); stock is the number on hand
               and 0 shows the combination as sold out; priceZMW is optional, otherwise the product price.
       inBox:  what comes with it: [{ item: 'USB-C cable' }, { item: 'Wall charger', addonZMW: 120 }]
               Without addonZMW it is included; with addonZMW it is an optional add-on the buyer can tick.
       commit: buyer commit pricing, { min: 450, max: 520 }. Buyers name a price between min and
               max and the seller confirms it on WhatsApp; priceZMW stays the Buy now price.
               max must not be above priceZMW. Buyers can see min, so set one you would accept.
       priceTiers: bulk prices, [{ min: 10, price: 150 }, { min: 100, price: 142 }]. Up to 4, from the
               smallest quantity up, each lower than the one before and than priceZMW.
       Trade buying (farms, building sites, shops and other businesses buying in quantity):
       sellUnit: what the price is for, e.g. 'bag', 'tonne', 'sheet', 'm3'. See SELL_UNITS in
               js/products.js. Omit to sell by the item. Put the size in the title ("Cement, 50 kg bag").
       trade:  true lets one order take up to 9,999 instead of 99. With it:
               minQty:  the minimum order, e.g. 20.   qtyStep: sold in multiples of, e.g. 10.
               minQty must be a multiple of qtyStep, and bulk prices start above minQty.
       heavy:  true for heavy or bulky items that go by truck or are collected. Buyers see that
               the delivery fee is quoted for their order before they pay.
       unitWeightKg: weight of one unit in kg, e.g. 50. Helps quote delivery for large orders.
     reviews: [{ name, rating: 1-5, date: 'YYYY-MM-DD', title, text, verified }]
               verified: true only for a confirmed order delivered to that customer.
               The average and star breakdown are worked out from these when the page loads.
     image: square photo, 600×600, WebP or JPEG under 80KB, in assets/products/
     images (optional): up to 6 more photos of the same item, shown as thumbnails under the main
       photo, e.g. [{ src: 'assets/products/L004-2.webp', alt: 'Side view showing the USB-C port' }].
       Each needs alt text saying what it shows. Same size and framing as the main photo.
     Keep product images faithful to the actual item, including its colour and contents.
     Use consistent square framing and a clean background; do not add campaign text.
     Decorative 3D category artwork belongs in department and campaign panels, not
     as a replacement for real product photography. Sample illustrations stay in demo mode.
     Reviews must come from real customers. */
  products: [],

  /* Promotions run by sellers. Optional image: a 1600×500 banner shown in the homepage
     carousel while the promotion is live. Sellers can also create their own in the
     Seller Centre demo; those are saved in that browser only until Phase 2. */
  promotions: [],

  // Voucher codes customers can enter in the cart: { code, percent, maxOff, minSpend, label },
  // or { code, amount, minSpend, label } for kwacha off. Connected, staff run vouchers in the admin panel.
  vouchers: [],

  // Order shown when someone types its number on the Track order page (demo only)
  demoOrder: null
};
