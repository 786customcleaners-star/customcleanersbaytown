// Website coupons shown in the Specials section of the home page.
// Each card shows itself from `start` (optional) through `end` (YYYY-MM-DD),
// checked in the visitor's browser, so a future month can be added ahead of time.
export const coupons = [
  {
    id: 'deccoupon',
    tag: 'December special',
    title: '$5 off any order of $25 or more',
    bold: 'Regular dry clean items only.',
    text: 'Both stores, through December 31, 2026. Show this coupon or say code WEB5 at drop-off.',
    fine: 'One per household. Not valid with other offers or on leather, alterations, household items, wedding gowns or same-day service.',
    end: '2026-12-31',
  },
  {
    id: 'jancoupon',
    tag: 'January special',
    title: '$10 off comforters and drapes',
    bold: 'Any comforter or drape order of $40 or more.',
    text: 'Both stores, through January 31, 2027. Show this coupon or say code WEB10 at drop-off.',
    fine: 'One per household. Not valid with other offers or on leather, alterations, wedding gowns or same-day service.',
    start: '2027-01-01',
    end: '2027-01-31',
  },
];
