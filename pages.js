/* Weis Printing — detail pages, estimate tool and file checker.
   Everything on these pages is draft content. Edit the text below, then save. */

function IMG(id){return (''+id).indexOf('/')>0?'img/'+id+'.jpg':'img/s/'+id+'.jpg'}
function isReal(id){return (''+id).indexOf('real/')===0}

/* ---------------------------------------------------------------
   DETAIL PAGES
   cat   : 'occasion' or 'service'
   items : what is usually ordered / what we print  [name, description]
   notes : good to know
   gal   : inspiration photos [photo id, caption]  (stock photos for now)
   preset: which estimate preset the "estimate" button opens
---------------------------------------------------------------- */
var DETAIL={

/* ===== JEWISH OCCASIONS ===== */
'bar-mitzvah':{cat:'occasion',label:'Jewish Occasions',title:'Bar Mitzvah',em:'printing',hero:5192347,
  intro:'From the invitation to the bentcher on the table, we print everything a bar mitzvah needs, in Hebrew and English. Tell us the date and the style you have in mind and we will help you put the whole set together.',
  itemsTitle:'What families usually order',
  items:[
    ['Invitations','The main invitation, in Hebrew, English or both, with matching envelopes.'],
    ['Reply cards','Reply cards and envelopes, or a line on the invitation pointing to an online reply.'],
    ['Bentchers','Personalised bentchers with the bochur\'s name and the date on the cover.'],
    ['Signing board','A large board with a photo or design for guests to sign, kept as a keepsake.'],
    ['Place cards & table numbers','Seating cards for each guest and numbers for each table.'],
    ['Seating chart','A printed chart at the entrance so guests can find their table.'],
    ['Menus','One per table or one per setting, matched to the invitation.'],
    ['Welcome sign','A sign for the entrance to the hall or the kiddush.'],
    ['Pshetl booklet','The bar mitzvah bochur\'s pshetl or dvar Torah as a small booklet for guests.'],
    ['Thank-you cards','Matching cards to send after the simcha.']],
  notes:['Start around eight to ten weeks before the simcha if you can. If you have less time, call us and we will tell you what is possible.','Hebrew dates, names and pesukim are checked carefully before anything goes to print.','Bring your own design or a design from your graphic artist, or ask us about setting it up for you.','Order the bentchers and table items together with the invitations so everything matches.'],
  gal:[['real/sign-jake',"Name sign for a bar mitzvah"],['real/bentcher-aden',"Bentchers on the table"],['real/boards-gary',"Seating chart and welcome board"],['real/label-benji-square',"Water bottle label, 50 mm square"],['real/surfboard-theme',"Surfboard theme: boards and welcome sign"],['real/sign-shua',"Blue and gold name sign"],['real/board-asher',"Signing board and welcome board"],['real/bentcher-gavi',"Bentcher card for a bar mitzvah"]],
  rel:['name-signs','bas-mitzvah','bentchers','event-stationery'],preset:'barmitzvah'},

'bas-mitzvah':{cat:'occasion',label:'Jewish Occasions',title:'Bas Mitzvah',em:'printing',hero:20074173,
  intro:'Invitations and everything on the table for a bas mitzvah (bat mitzvah), in whatever style suits her: classic, floral, modern or bright. We print in Hebrew and English and match every piece to the invitation.',
  itemsTitle:'What families usually order',
  items:[
    ['Invitations','The main invitation with matching envelopes, in any size or shape.'],
    ['Reply cards','Reply cards and envelopes, or a short line with reply details.'],
    ['Signing board','A board with her name or photo for guests to sign.'],
    ['Bentchers or Tehillim cards','Personalised bentchers, brocha cards or a Tehillim booklet with her name and the date.'],
    ['Hafrashas challah cards','Cards with the brocha and tefillos for a challah bake.'],
    ['Place cards & table numbers','Seating cards and table numbers matched to the invitation.'],
    ['Menus','Menus for each table or each setting.'],
    ['Welcome sign','A sign for the entrance.'],
    ['Favour labels','Stickers and tags for favours and take-home gifts.'],
    ['Thank-you cards','Matching cards to send afterwards.']],
  notes:['Start around eight to ten weeks ahead if you can. Short on time? Call us.','Bring a colour or a theme and we will carry it across every piece.','Hebrew names and dates are checked before printing.','You can order one item or the whole set.'],
  gal:[['real/sign-aliza',"Name sign for a bas mitzvah"],['real/label-dahlia',"Water bottle labels"],['real/sign-dahlia',"Name sign in a glitter print"],['real/label-eliya',"Floral water bottle labels"],['real/label-wraps',"Oval labels on wraps"],['real/label-giftbox',"Labels for gift boxes"],['real/sign-jayde',"Name sign with a printed gradient"],['real/menu-arch',"Arch-shaped menus"]],
  rel:['name-signs','bar-mitzvah','bentchers','stickers'],preset:'basmitzvah'},

'wedding':{cat:'occasion',label:'Jewish Occasions',title:'Wedding',em:'printing',hero:11845493,
  intro:'Invitations with the Hebrew text set properly, the kesubah (ketubah), bentchers, and everything for the tables. We will walk you through what is needed and when, so nothing is left to the last week.',
  itemsTitle:'What families usually order',
  items:[
    ['Save-the-dates','A card or a design to send out early, especially for guests travelling.'],
    ['Invitations','Hebrew and English, with kabbolas ponim and chuppah times, and matching envelopes.'],
    ['Reply cards','Reply cards and envelopes.'],
    ['Kesubah','Set from the text your Rabbi provides, and printed on quality paper.'],
    ['Bentchers','Personalised bentchers with the names of the chosson and kallah and the date.'],
    ['Place cards & seating chart','Seating cards for each guest and a chart at the entrance.'],
    ['Table numbers & menus','Matched to the invitation.'],
    ['Welcome signs','Signs for the kabbolas ponim, chuppah and hall.'],
    ['Sheva Brochos cards','Cards for those honoured with a brocha under the chuppah.'],
    ['Aufruf and Shabbos kallah invitations','Smaller invitations for the Shabbos before.'],
    ['Thank-you cards','Matching cards to send after the wedding.']],
  notes:['Three months ahead is comfortable for a full wedding set. If the wedding is sooner, call us and we will plan around your date.','The Hebrew text, names and date are checked line by line before printing.','Tell us how many invitations and how many guests, and we will work out quantities for everything else.','Ask to see paper samples so you can feel the stock before you choose.'],
  gal:[['real/welcome-arch',"Arch welcome board for a wedding"],['real/seating-arch',"Arch seating board"],['real/bentcher-foil',"Wedding bentcher with gold foil"],['real/welcome-floral',"Floral wedding welcome board"],['real/seating-floral',"Matching floral seating chart"],['real/bentcher-wedding',"Wedding bentchers"],['real/welcome-wedding',"Wedding welcome board"],['real/menu-arch-tables',"Menus along the tables"]],
  rel:['sheva-brochos','lchaim','bentchers','event-stationery'],preset:'wedding'},

'lchaim':{cat:'occasion',label:'Jewish Occasions',title:'L\'chaim & Vort',em:'printing',hero:36873712,
  intro:'A l\'chaim or vort usually comes together quickly. We can turn an invitation and a few signs around fast so the news goes out looking right.',
  itemsTitle:'What families usually order',
  items:[
    ['Invitation','A printed invitation, or a design sized for sending by phone as well.'],
    ['Welcome sign','A mazel tov sign with both names for the entrance.'],
    ['Table cards','Small cards for the tables or the dessert buffet.'],
    ['Bentchers','If there is a seudah, simple bentchers with the names and date.'],
    ['Thank-you cards','Cards for the chosson and kallah to send afterwards.']],
  notes:['Need it this week? Call us and we will tell you what can be done in time.','If you are planning the wedding printing too, we can keep the same style running through both.'],
  gal:[['real/menu-drinks',"Framed drinks menu"],['real/menu-drinks-2',"Drinks menu at the bar"],['real/welcome-wedding',"Wedding welcome board"],['real/table-numbers',"Table numbers"]],
  rel:['wedding','sheva-brochos','event-stationery'],preset:'lchaim'},

'sheva-brochos':{cat:'occasion',label:'Jewish Occasions',title:'Sheva Brochos',em:'printing',hero:29040997,
  intro:'Invitations, brocha cards and bentchers for each night of Sheva Brochos (Sheva Brachot). Hosting one night or organising the whole week, we can print a matching set.',
  itemsTitle:'What hosts usually order',
  items:[
    ['Invitations','A printed card or a design to send by phone, for one night or the full week.'],
    ['Brocha cards','A set of cards with each of the seven brochos for those being honoured.'],
    ['Bentchers','Bentchers with the Sheva Brochos included.'],
    ['Place cards','Seating cards for the table.'],
    ['Menus','A menu for each table or setting.'],
    ['Booklets','A small booklet of divrei Torah or zemiros for the evening.']],
  notes:['These are usually small quantities, so they can often be done quickly.','Send us the host names, date, time and address and we will set the invitation for you.'],
  gal:[['real/table-numbers',"Table numbers"],['real/menu-arch-tables',"Menus along the tables"],['real/bentcher-wedding',"Wedding bentchers"],['real/label-napkin',"Name sticker on a place setting"]],
  rel:['wedding','bentchers','booklets'],preset:'shevabrochos'},

'bris-kiddush':{cat:'occasion',label:'Jewish Occasions',title:'Bris, Kiddush & Upsherin',em:'printing',hero:9241890,
  intro:'For a bris (brit milah), a kiddush, a pidyon haben or an upsherin, there is rarely much notice. We print invitations, bentchers, signs and labels quickly.',
  itemsTitle:'What families usually order',
  items:[
    ['Invitations','Printed cards or a design for sending by phone.'],
    ['Bentchers','Bentchers with the family name and date.'],
    ['Signs','A mazel tov or welcome sign for the shul or hall.'],
    ['Pekelach labels','Stickers and tags for pekelach and take-home bags.'],
    ['Table cards','Cards for the tables and the buffet.'],
    ['Thank-you cards','Cards to send afterwards.']],
  notes:['Short notice is normal for these. Call us and we will tell you what we can have ready.','Keep a design on file with us and we can reprint it for the next simcha.'],
  gal:[['real/board-yehuda',"Mazel tov board for a balloon stand"],['real/label-napkin',"Name sticker on a place setting"],['real/label-drinks',"Labels for drinks"],['real/bentcher-gavi',"Bentcher card for a bar mitzvah"]],
  rel:['stickers','bentchers','event-stationery'],preset:'kiddush'},

'yom-tov':{cat:'occasion',label:'Jewish Occasions',title:'Yom Tov',em:'printing',hero:9508010,
  intro:'Printing for the whole Jewish year: Rosh Hashanah cards, Purim labels, Pesach booklets, calendars and more, for families, shuls and schools.',
  itemsTitle:'What we print through the year',
  items:[
    ['Rosh Hashanah cards','Shanah tovah cards for families, businesses and organisations.'],
    ['Mishloach manos labels','Purim labels, tags and cards with your family name.'],
    ['Haggadah companions','Booklets, covers and inserts for the Seder.'],
    ['Zemiros booklets','Booklets for Shabbos and Yom Tov tables.'],
    ['Sukkah posters','Posters and decorations for the sukkah.'],
    ['Chanukah cards','Cards and labels for gifts.'],
    ['Calendars','Wall and desk calendars with Jewish dates for shuls, schools and businesses.']],
  notes:['Yom Tov is our busiest time. Order early to be sure of your date.','Shuls and schools printing every year can keep artwork on file with us.'],
  gal:[[9508010,'Rosh Hashanah'],[4038237,'Chanukah'],[35013837,'Calendars'],[12324202,'Labels']],
  rel:['calendars','stickers','booklets','newsletters'],preset:''},

'bentchers':{cat:'occasion',label:'Jewish Occasions',title:'Bentchers',em:'& booklets',hero:9241890,
  intro:'Personalised bentchers for a simcha, for Shabbos (Shabbat) and Yom Tov, or for a shul or school. Choose the nusach, the cover and the size, and we print the names and date on the front.',
  itemsTitle:'What you can choose',
  items:[
    ['Cover','Your names, the date and a design that matches the invitation.'],
    ['Nusach','Ashkenaz, Sefard, Chabad or Edot HaMizrach. Tell us which and we will set it.'],
    ['Size','Pocket size, standard, or a larger booklet with zemiros.'],
    ['Contents','Bentching only, or with zemiros, Sheva Brochos and kiddush.'],
    ['Binding','Stapled booklets or a square spine for thicker booklets.'],
    ['Quantity','From a small family set to several hundred for a simcha.']],
  notes:['Order with your invitations so the cover matches.','Allow enough for every guest plus a few to keep.','Bentchers with Hebrew text are checked before printing.'],
  gal:[['real/bentcher-aden',"Bentchers on the table"],['real/bentcher-gavi',"Bentcher card for a bar mitzvah"],['real/bentcher-foil',"Wedding bentcher with gold foil"],['real/bentcher-wedding',"Wedding bentchers"],['real/bentcher-nadav',"Bentchers set out on the tables"]],
  rel:['wedding','bar-mitzvah','booklets'],preset:''},

'name-signs':{cat:'occasion',label:'Jewish Occasions',title:'Name signs',em:'& cut-outs',hero:'real/sign-jonah-gabriel',
  intro:'A name cut out and printed in any style, colour or pattern, as the centrepiece of the room. We make them for bar and bas mitzvahs, birthdays and any simcha, and match them to the rest of your printing.',
  itemsTitle:'Your options',
  items:[
    ['Any name, any lettering','Script, block letters or a style matched to your invitation.'],
    ['Printed finish','A solid colour, a gradient, glitter-look, marble or a pattern from your theme.'],
    ['Freestanding or hanging','Standing on a table or buffet, or hung as a round sign.'],
    ['Round boards','A printed board for a balloon stand or backdrop.'],
    ['Themed shapes','Shapes to suit the theme, such as a surfboard or a basketball.'],
    ['Matching pieces','Bottle labels, signs and table cards in the same design.']],
  notes:['Tell us the name, the colours and where it will stand, and we will suggest a size.','Send a photo of your invitation or balloon colours so the sign matches.','Order the labels and boards at the same time so everything is in one style.'],
  gal:[['real/sign-jake',"Name sign for a bar mitzvah"],['real/sign-aliza',"Name sign for a bas mitzvah"],['real/sign-jonah-gabriel',"Two names for a twin bar mitzvah"],['real/sign-dahlia',"Name sign in a glitter print"],['real/sign-shua',"Blue and gold name sign"],['real/sign-kivi',"Name cut-out with balloons"],['real/sign-gaby',"Glitter-print name sign"],['real/sign-jayde',"Name sign with a printed gradient"],['real/sign-mikee',"Name cut-out on the buffet table"],['real/sign-gavriel',"Gold name sign on the buffet"],['real/sign-oren',"Name sign above the sweets table"],['real/sign-nate',"Round basketball board"],['real/sign-asher',"Hanging round name sign"],['real/sign-joshua',"Name sign with matching labels"],['real/board-yehuda',"Mazel tov board for a balloon stand"]],
  rel:['bar-mitzvah','bas-mitzvah','stickers','large-format'],preset:''},

/* ===== BUSINESS ===== */
'business-cards':{cat:'service',label:'Business Printing',title:'Business cards',em:'',hero:5706020,
  intro:'Business cards on the stock and finish that suit your brand, in small or large quantities. Send your artwork, or ask us about setting up a card for you.',
  itemsTitle:'Your options',
  items:[
    ['Size','Standard 90 x 55 mm, or a custom size.'],
    ['Stock','Coated, uncoated or a heavier premium card.'],
    ['Finish','Matte or gloss lamination, or left uncoated so you can write on it.'],
    ['Sides','Printed one side or both, in full colour.'],
    ['Corners','Square or rounded.'],
    ['Quantity','Short runs for one person, or sets for a whole team.']],
  notes:['Keep text at least 5 mm in from the edge.','Add 3 mm bleed if your background runs to the edge. Our File Prep page shows how.','Ordering for several staff? Send one list of names and we will set them all to match.'],
  gal:[[5706020,'Clean, simple cards'],[8166563,'Card against colour'],[190295,'Matching envelopes']],
  rel:['letterheads','folders','flyers'],preset:'business'},

'letterheads':{cat:'service',label:'Business Printing',title:'Letterheads',em:'& stationery',hero:4968675,
  intro:'Letterheads, compliment slips, envelopes and notepads printed to match, so everything that leaves your office looks like it came from the same place.',
  itemsTitle:'What we print',
  items:[
    ['Letterheads','A4 letterheads on quality uncoated paper that runs through an office printer.'],
    ['Compliment slips','DL slips to match.'],
    ['Envelopes','DL, C5 and C4 envelopes printed with your logo and return address.'],
    ['Notepads','Printed pads in A4, A5 or DL.'],
    ['Continuation sheets','Plain or lightly branded second pages.']],
  notes:['Tell us what printer you use in the office so we choose a paper that feeds well.','Order letterheads and envelopes together so the colours match.'],
  gal:[[4968675,'Envelopes in matching tones'],[190295,'A set of envelopes'],[7333505,'Good paper shows']],
  rel:['business-cards','folders','ncr'],preset:'business'},

'folders':{cat:'service',label:'Business Printing',title:'Presentation folders',em:'',hero:34293528,
  intro:'A printed folder holds a proposal, a welcome pack or an information kit together and makes it look finished. We print folders with pockets and a slot for your business card.',
  itemsTitle:'Your options',
  items:[
    ['Size','A4 is standard. Other sizes on request.'],
    ['Pockets','One pocket or two.'],
    ['Card slot','A cut slot to hold a business card.'],
    ['Finish','Matte or gloss lamination for a folder that lasts.'],
    ['Inserts','Matching letterheads and information sheets to go inside.']],
  notes:['Folders are cut to a template. Ask us for the template before you start your design.','Allow a little longer than flat printing, because folders are cut and glued after printing.'],
  gal:[[34293528,'Files in order'],[8872719,'Printed inserts'],[5706020,'Matching cards']],
  rel:['business-cards','letterheads','booklets'],preset:''},

'ncr':{cat:'service',label:'Business Printing',title:'NCR forms',em:'& books',hero:7651555,
  intro:'Carbonless invoice books, receipt books, order forms and delivery dockets. Write once and get one, two or three copies, numbered in order.',
  itemsTitle:'Your options',
  items:[
    ['Parts','Duplicate (two-part) or triplicate (three-part).'],
    ['Format','Books with a cover and writing shield, or loose pads.'],
    ['Numbering','Numbered in sequence, starting from any number you choose.'],
    ['Size','A4, A5 or DL.'],
    ['Layout','Your own fields and logo. Send an existing form and we can match it.']],
  notes:['Tell us the last number in your current book and we will carry on from there.','Send a photo of your current form if you do not have the artwork.'],
  gal:[[7651555,'Forms that are easy to fill in'],[8872719,'Invoices'],[6192763,'Pads']],
  rel:['letterheads','business-cards','school'],preset:''},

'flyers':{cat:'service',label:'Business Printing',title:'Flyers',em:'& leaflets',hero:6565755,
  intro:'Flyers and leaflets for a sale, an event, a letterbox drop or a counter. Short runs or bulk, one side or two.',
  itemsTitle:'Your options',
  items:[
    ['Size','A4, A5, A6 or DL.'],
    ['Paper','Light paper for letterboxes, or a heavier stock for handing out.'],
    ['Sides','One side or both, in full colour.'],
    ['Folding','Flat, folded in half, or folded in three.'],
    ['Quantity','From fifty for a noticeboard to thousands for a drop.']],
  notes:['Put the key message and date large enough to read at arm\'s length.','For a deadline, tell us the date you need them in hand and we will work back from it.'],
  gal:[[6565755,'Handing out a flyer'],[35515543,'Posters and notices'],[8166563,'Colour']],
  rel:['booklets','large-format','business-cards'],preset:'business'},

'booklets':{cat:'service',label:'Business Printing',title:'Booklets',em:'& brochures',hero:36682054,
  intro:'Brochures, programs, reports, catalogues and manuals, folded or bound. Send the pages and we will advise on the best way to put them together.',
  itemsTitle:'Your options',
  items:[
    ['Folded brochures','A single sheet folded in half or in three.'],
    ['Stapled booklets','Saddle-stitched booklets, in multiples of four pages.'],
    ['Square spine','Perfect binding for thicker books and reports.'],
    ['Cover','The same paper throughout, or a heavier cover with lamination.'],
    ['Size','A4, A5, DL or custom.']],
  notes:['Stapled booklets need a page count that divides by four: 8, 12, 16 and so on.','Send pages as single pages in order, not as spreads. We arrange them for printing.'],
  gal:[[36682054,'Stacked booklets'],[8084481,'Pages and spreads'],[3866816,'Folded and stacked']],
  rel:['flyers','newsletters','bentchers'],preset:''},

'large-format':{cat:'service',label:'Business Printing',title:'Large format',em:'& signage',hero:40241484,
  intro:'Posters, pull-up banners, signs and boards for shopfronts, events and simchas.',
  itemsTitle:'What we print',
  items:[
    ['Posters','A3, A2, A1 and larger.'],
    ['Pull-up banners','A printed banner in a stand that packs into a bag.'],
    ['Signs','Corflute and foamboard signs for indoors or out.'],
    ['Signing boards','Mounted boards for guests to sign at a simcha.'],
    ['Window graphics','Printed graphics for shop windows.'],
    ['Event signage','Welcome signs, seating charts and direction signs.']],
  notes:['Large prints need large files. Our File Prep page shows what size your image needs to be.','Tell us where the sign will be used, indoors or outdoors, so we choose the right material.'],
  gal:[['real/wall-asher',"Printed feature wall"],['real/boards-gary',"Seating chart and welcome board"],['real/surfboard-large',"Full-size printed surfboard"],['real/seating-arch-white',"Seating board"],['real/welcome-floral',"Floral wedding welcome board"],['real/board-yehuda',"Mazel tov board for a balloon stand"],['real/seating-burgundy',"Seating board"],['real/surfboard-theme',"Surfboard theme: boards and welcome sign"]],
  rel:['flyers','event-stationery','bar-mitzvah'],preset:''},

'calendars':{cat:'service',label:'Business Printing',title:'Calendars',em:'& diaries',hero:32381238,
  intro:'Wall calendars, desk calendars and diaries for businesses, shuls and schools, with Jewish dates, candle-lighting times and your own events if you want them.',
  itemsTitle:'Your options',
  items:[
    ['Wall calendars','Stapled or wire-bound, with a hanging hole.'],
    ['Desk calendars','A stand-up calendar for the desk.'],
    ['Jewish dates','Hebrew dates, parshios and Yomim Tovim marked on each month.'],
    ['Your own dates','School terms, shul events or business dates added in.'],
    ['Sponsors','Space for sponsors or advertisers, for fundraising calendars.']],
  notes:['Calendars for Rosh Hashanah should be ordered over the summer break.','Send your photos at full size. Small images from a phone message will print soft.'],
  gal:[[32381238,'A simple wall calendar'],[8042344,'Desk calendar'],[35013837,'Clean monthly layout']],
  rel:['yom-tov','newsletters','booklets'],preset:''},

'stickers':{cat:'service',label:'Business Printing',title:'Stickers',em:'& labels',hero:12324202,
  intro:'Custom stickers and labels in any shape, size or quantity, for products, packaging, mishloach manos, pekelach and favours.',
  itemsTitle:'Your options',
  items:[
    ['Shape','Round, square, rectangle or cut to your own shape.'],
    ['Material','Paper for indoor use, or vinyl where it needs to last.'],
    ['Finish','Matte or gloss.'],
    ['Format','On sheets, or cut individually.'],
    ['Quantity','A few sheets or thousands.']],
  notes:['Tell us what the label will stick to, such as a jar, a bag or a box, so we choose the right material.','Keep text away from the edge so nothing is lost when the labels are cut.'],
  gal:[['real/label-dahlia',"Water bottle labels"],['real/label-benji',"Water bottle label, 65 x 40 mm"],['real/label-eliya',"Floral water bottle labels"],['real/label-twins',"Water bottle label for a twin bar mitzvah"],['real/label-wraps',"Oval labels on wraps"],['real/label-giftbox',"Labels for gift boxes"],['real/label-drinks',"Labels for drinks"],['real/label-napkin',"Name sticker on a place setting"]],
  rel:['yom-tov','bris-kiddush','flyers'],preset:''},

'event-stationery':{cat:'service',label:'Event Printing',title:'Event stationery',em:'',hero:759493,
  intro:'Everything printed for the day itself: place cards, table numbers, menus, seating charts and signs, matched to your invitation.',
  itemsTitle:'What we print',
  items:[
    ['Save-the-dates','Cards to send out early.'],
    ['Place cards','A card for each guest, with names printed from your list.'],
    ['Table numbers','Numbers or names for each table.'],
    ['Seating charts','A large chart for the entrance.'],
    ['Menus','One per table or one per setting.'],
    ['Signs','Welcome signs and direction signs.'],
    ['Thank-you cards','Matching cards for afterwards.']],
  notes:['Send your guest list as a spreadsheet and we will set the names for you.','Guest lists change. Tell us your final date for changes and we will plan printing around it.'],
  gal:[['real/table-numbers',"Table numbers"],['real/menu-arch',"Arch-shaped menus"],['real/place-surfboard',"Surfboard place cards"],['real/menu-drinks',"Framed drinks menu"],['real/seating-burgundy',"Seating board"],['real/welcome-arch',"Arch welcome board for a wedding"],['real/board-asher',"Signing board and welcome board"],['real/menu-arch-tables',"Menus along the tables"]],
  rel:['wedding','bar-mitzvah','bas-mitzvah','large-format'],preset:''},

/* ===== COMMUNITY & SCHOOLS ===== */
'newsletters':{cat:'service',label:'Community & Schools',title:'Newsletters',em:'& bulletins',hero:3866816,
  intro:'Weekly and monthly newsletters and bulletins for shuls, schools and community organisations, printed on a regular schedule.',
  itemsTitle:'How it works',
  items:[
    ['Regular schedule','Send the file by an agreed time each week and collect on an agreed day.'],
    ['Format','A single sheet, a folded sheet, or a stapled booklet.'],
    ['Colour','Full colour, or black and white to keep costs down.'],
    ['Quantity','The same number each week, or change it as you need.'],
    ['Delivery','Collect from Caulfield North, or ask about delivery.']],
  notes:['Shabbos bulletins need to be in hand by Friday morning. Tell us your deadline and we will set a cut-off for files.','Regular community printing can be arranged at an ongoing rate. Call us to discuss.'],
  gal:[[3866816,'Printed and stacked'],[8084481,'Pages'],[36682054,'Booklet format']],
  rel:['booklets','calendars','school'],preset:''},

'school':{cat:'service',label:'Community & Schools',title:'School',em:'& camp printing',hero:6192763,
  intro:'Forms, booklets, notices and stationery for schools, kindergartens and camps.',
  itemsTitle:'What we print',
  items:[
    ['Forms','Enrolment forms, permission slips and medical forms.'],
    ['Booklets','Handbooks, yearbooks, siddur inserts and workbooks.'],
    ['Notices & flyers','Event flyers and notices to send home.'],
    ['Camp printing','Packing lists, bunk lists, schedules, staff badges and signs.'],
    ['Certificates','Awards and certificates for assemblies and graduations.'],
    ['Labels','Name labels and stickers.']],
  notes:['Send the whole term\'s printing as one list and we can plan it together.','Regular school printing can be arranged at an ongoing rate. Call us to discuss.'],
  gal:[[6192763,'Books and pads'],[8872719,'Forms'],[8112198,'Certificates']],
  rel:['certificates','newsletters','booklets'],preset:''},

'certificates':{cat:'service',label:'Community & Schools',title:'Certificates',em:'& awards',hero:8112198,
  intro:'Certificates and awards on quality card for schools, shuls and organisations, with each name printed for you.',
  itemsTitle:'Your options',
  items:[
    ['Names printed','Send a list and we print each certificate with its own name.'],
    ['Stock','Heavier card that feels like an award.'],
    ['Design','Your own design, or ask us about setting one up.'],
    ['Size','A4 or A5.'],
    ['Quantity','One certificate or a whole year level.']],
  notes:['Send names as a spreadsheet, spelled exactly as they should print.','Order a few blanks for late additions.'],
  gal:[[8112198,'A framed certificate'],[7333505,'Good paper and a seal'],[6192763,'School stationery']],
  rel:['school','newsletters','calendars'],preset:''}
};

var GROUPS={
  occasions:['bar-mitzvah','bas-mitzvah','wedding','lchaim','sheva-brochos','bris-kiddush','yom-tov','bentchers','name-signs'],
  business:['business-cards','letterheads','folders','ncr','flyers','booklets','large-format','calendars','stickers','event-stationery'],
  community:['newsletters','school','certificates']
};
function fullTitle(d){return d.title+(d.em?' '+d.em:'')}
function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;')}

function renderDetail(slug){
  var d=DETAIL[slug],h='';
  var back=d.cat==='occasion'?'jewish':'services';
  h+='<div class="dt-hero" style="background-image:url(\''+IMG(d.hero)+'\')"><div class="ink sm"><i></i><i></i><i></i></div><div class="dt-hero-inner">'
    +'<button class="dt-crumb" onclick="goTo(\''+back+'\')">&larr; '+esc(d.label)+'</button>'
    +'<h1 class="sec-h lt">'+esc(d.title)+(d.em?' <em>'+esc(d.em)+'</em>':'')+'</h1>'
    +'<p class="sec-p lt">'+esc(d.intro)+'</p>'
    +'<div class="hero-btns" style="margin:1.8rem 0 0">'
    +'<button class="btn btn-gold" onclick="goTo(\'contact\')">Get a quote &rarr;</button>'
    +((d.preset&&window.ESTIMATE_ON)?'<button class="btn btn-out" onclick="openEstimate(\''+d.preset+'\')">Get a rough estimate</button>':'')
    +'</div></div></div>';
  h+='<section class="sec"><div class="sec-inner"><div class="sec-label rv">'+esc(d.itemsTitle)+'</div>'
    +'<div class="dt-items">';
  d.items.forEach(function(it,i){h+='<div class="dt-item rv"><div class="dt-n">'+(i<9?'0':'')+(i+1)+'</div><div><div class="dt-t">'+esc(it[0])+'</div><div class="dt-d">'+esc(it[1])+(it[0]==='Kesubah'?' <a href="javascript:void(0)" onclick="goTo(\'kesubah\')" style="color:var(--gd);font-weight:600;text-decoration:underline">How we prepare a kesubah</a>':'')+'</div></div></div>'});
  h+='</div>';
  if(d.cat==='occasion')h+='<p class="dt-fine rv">This is a guide to what people commonly order, not a fixed package. Order one item or all of them.</p>';
  h+='</div></section>';
  h+='<section class="sec alt"><div class="sec-inner"><div class="sec-label rv">Ideas &amp; inspiration</div><h2 class="sec-h rv">A few <em>starting points.</em></h2>'
    +'<div class="gal">';
  d.gal.forEach(function(g){h+='<figure class="gal-i rv" onclick="lbOpen(this)">'+(isReal(g[0])?'<span class="gal-real">Our work</span>':'')+'<img loading="lazy" src="'+IMG(g[0])+'" alt="'+esc(g[1])+'"><figcaption>'+esc(g[1])+'</figcaption></figure>'});
  h+='</div><p class="dt-fine rv">Photos marked "Our work" are Weis Printing jobs. The others are for inspiration. Call us to see more samples and paper stocks.</p></div></section>';
  h+='<section class="sec"><div class="sec-inner dt-two"><div><div class="sec-label rv">Good to know</div><ul class="dt-notes">';
  d.notes.forEach(function(n){h+='<li class="rv">'+esc(n)+'</li>'});
  h+='</ul></div><div class="dt-call rv"><h3>'+(d.cat==='occasion'?'Planning a simcha?':'Ready to start?')+'</h3>'
    +'<p>Call us and we will walk you through it, from the first idea to the finished print.</p>'
    +'<a class="dt-ph" href="tel:+61414332990">0414 332 990</a>'
    +'<a class="dt-ml" href="mailto:weisprinting@gmail.com">weisprinting@gmail.com</a>'
    +'<button class="btn btn-gold" onclick="goTo(\'contact\')">Send a quote request &rarr;</button></div></div></section>';
  h+='<section class="sec sm alt"><div class="sec-inner"><div class="sec-label rv">Related</div><div class="rel">';
  d.rel.forEach(function(r){if(DETAIL[r])h+='<button class="rel-c" onclick="goTo(\''+r+'\')"><img loading="lazy" src="'+IMG(DETAIL[r].hero)+'" alt=""><span>'+esc(fullTitle(DETAIL[r]))+' &rarr;</span></button>'});
  h+='</div></div></section>';
  document.getElementById('page-detail').innerHTML=h;
  document.title=fullTitle(d)+' | Weis Printing';
}

/* cards for the Jewish Occasions and Services listing pages */
function cardGrid(slugs){
  return slugs.map(function(s){var d=DETAIL[s];
    return '<div class="serve-card rv" onclick="goTo(\''+s+'\')"><div class="sc-img"><img loading="lazy" src="'+IMG(d.hero)+'" alt="'+esc(fullTitle(d))+'"><div class="sc-img-ov"></div><div class="sc-label"><div class="sc-label-title">'+esc(fullTitle(d))+'</div></div></div><div class="sc-body"><div class="sc-desc">'+esc(d.intro.split('. ')[0])+'.</div><div class="sc-link">See details &rarr;</div></div></div>'}).join('');
}
function menuLinks(slugs){return slugs.map(function(s){return '<a href="javascript:void(0)" onclick="goTo(\''+s+'\')">'+esc(fullTitle(DETAIL[s]))+'</a>'}).join('')}

/* ---------------------------------------------------------------
   ESTIMATE TOOL
   DRAFT FIGURES. These are placeholder numbers so the tool can be
   tried out. Replace them with real Weis Printing prices.
   setup = one-off cost, lo / hi = price range per item (AUD)
---------------------------------------------------------------- */
var PRICES=[
 ['inv','Invitations with envelopes',80,1.6,4.5,150],
 ['rsvp','Reply cards with envelopes',40,0.6,1.5,150],
 ['std','Save-the-dates',40,0.7,1.8,150],
 ['bench','Bentchers',90,2.2,5.5,200],
 ['board','Signing board',0,60,150,1],
 ['place','Place cards',20,0.35,0.9,200],
 ['tnum','Table numbers',15,2,5,20],
 ['chart','Seating chart',0,70,160,1],
 ['menu','Menus',30,0.9,2.5,20],
 ['sign','Welcome sign',0,60,160,1],
 ['book','Booklets (pshetl, zemiros, programs)',60,1.5,4,150],
 ['kes','Kesubah',0,120,350,1],
 ['brocha','Sheva Brochos card set',0,25,60,1],
 ['label','Stickers & labels',25,0.15,0.5,200],
 ['ty','Thank-you cards',40,0.8,2,100],
 ['bc','Business cards',30,0.12,0.4,250],
 ['lh','Letterheads',40,0.18,0.5,500],
 ['fly','Flyers',30,0.1,0.45,500],
 ['banner','Pull-up banner',0,140,260,1]
];
var PRESETS={
 barmitzvah:{name:'Bar Mitzvah',per:{inv:.6,rsvp:.6,bench:1,place:1,tnum:.1,menu:.1,ty:.4},fix:{board:1,chart:1,sign:1}},
 basmitzvah:{name:'Bas Mitzvah',per:{inv:.6,rsvp:.6,bench:1,place:1,tnum:.1,menu:.1,label:1,ty:.4},fix:{board:1,sign:1}},
 wedding:{name:'Wedding',per:{std:.5,inv:.5,rsvp:.5,bench:1,place:1,tnum:.1,menu:.1,ty:.4},fix:{kes:1,chart:1,sign:2,brocha:1}},
 lchaim:{name:'L\'chaim / Vort',per:{inv:.5,ty:.3},fix:{sign:1}},
 shevabrochos:{name:'Sheva Brochos',per:{inv:.6,bench:1,place:1,menu:.2},fix:{brocha:1}},
 kiddush:{name:'Bris / Kiddush / Upsherin',per:{inv:.5,bench:1,label:1},fix:{sign:1}},
 business:{name:'Business starter',per:{},fix:{bc:250,lh:500,fly:500}}
};
function money(n){return '$'+Math.round(n/10)*10}
function estRender(){
  var rows=document.getElementById('est-rows');if(!rows)return;
  rows.innerHTML=PRICES.map(function(p){return '<label class="est-row"><input type="checkbox" data-k="'+p[0]+'"><span class="est-name">'+esc(p[1])+'</span><input type="number" min="1" step="1" value="'+p[5]+'" data-q="'+p[0]+'" aria-label="Quantity"></label>'}).join('');
  rows.addEventListener('input',estCalc);
  document.getElementById('est-presets').innerHTML=Object.keys(PRESETS).map(function(k){return '<button class="est-chip" data-p="'+k+'" onclick="estPreset(\''+k+'\')">'+esc(PRESETS[k].name)+'</button>'}).join('');
  document.getElementById('est-guests').addEventListener('input',function(){if(estCur)estPreset(estCur)});
  estCalc();
}
var estCur='';
function estPreset(k){
  estCur=k;var pr=PRESETS[k],g=Math.max(10,+document.getElementById('est-guests').value||150);
  document.querySelectorAll('.est-chip').forEach(function(c){c.classList.toggle('on',c.getAttribute('data-p')===k)});
  PRICES.forEach(function(p){
    var cb=document.querySelector('[data-k="'+p[0]+'"]'),q=document.querySelector('[data-q="'+p[0]+'"]');
    var n=pr.fix[p[0]]||(pr.per[p[0]]?Math.ceil(g*pr.per[p[0]]/10)*10:0);
    cb.checked=n>0;if(n>0)q.value=n;
  });
  estCalc();
}
function estCalc(){
  var lo=0,hi=0,lines=[];
  PRICES.forEach(function(p){
    var cb=document.querySelector('[data-k="'+p[0]+'"]'),q=Math.max(1,+document.querySelector('[data-q="'+p[0]+'"]').value||1);
    cb.parentNode.classList.toggle('on',cb.checked);
    if(!cb.checked)return;
    var a=p[2]+p[3]*q,b=p[2]+p[4]*q;lo+=a;hi+=b;
    lines.push([q+' x '+p[1],money(a)+' to '+money(b)]);
  });
  var out=document.getElementById('est-out');
  if(!lines.length){out.innerHTML='<p class="est-empty">Tick the items you are thinking about, or pick an occasion to start with the usual set.</p>';return}
  out.innerHTML=lines.map(function(l){return '<div class="est-line"><span>'+esc(l[0])+'</span><b>'+l[1]+'</b></div>'}).join('')
    +'<div class="est-total"><span>Rough total</span><b>'+money(lo)+' to '+money(hi)+'</b></div>'
    +'<a class="btn btn-gold est-send" href="mailto:weisprinting@gmail.com?subject='+encodeURIComponent('Estimate request')+'&body='+encodeURIComponent('Hello Weis Printing,\n\nI used the estimate tool on your website and would like a proper quote for:\n\n'+lines.map(function(l){return '- '+l[0]}).join('\n')+'\n\nDate needed:\nName:\nPhone:\n')+'">Email this list for a real quote &rarr;</a>';
}
function openEstimate(k){goTo('estimate');if(k&&PRESETS[k])estPreset(k)}

/* ---------------------------------------------------------------
   FILE CHECKER (runs in the browser; nothing is uploaded anywhere)
---------------------------------------------------------------- */
var SIZES=[['Business card','90 x 55 mm',90,55],['DL','99 x 210 mm',99,210],['A6','105 x 148 mm',105,148],['A5','148 x 210 mm',148,210],['A4','210 x 297 mm',210,297],['A3','297 x 420 mm',297,420]];
function fpInit(){
  var sel=document.getElementById('pvsize'),chart=document.getElementById('size-chart');
  if(!sel)return;
  sel.innerHTML=SIZES.map(function(s,i){return '<option value="'+i+'"'+(i===4?' selected':'')+'>'+s[0]+' ('+s[1]+')</option>'}).join('');
  chart.innerHTML=SIZES.map(function(s,i){var px=function(mm){return Math.round((mm+6)/25.4*300)};
    return '<button class="sz" data-i="'+i+'"><span class="sz-box"><i style="width:'+(s[2]/4.2)+'px;height:'+(s[3]/4.2)+'px"></i></span><b>'+s[0]+'</b><span>'+s[1]+'</span><span class="sz-px">With bleed: '+(s[2]+6)+' x '+(s[3]+6)+' mm<br>'+px(s[2])+' x '+px(s[3])+' px at 300 DPI</span></button>'}).join('');
  chart.addEventListener('click',function(e){var b=e.target.closest('.sz');if(!b)return;sel.value=b.getAttribute('data-i');mark();document.querySelector('.pt-wrap').scrollIntoView({behavior:'smooth',block:'center'});if(last)draw(last)});
  function mark(){chart.querySelectorAll('.sz').forEach(function(b){b.classList.toggle('on',b.getAttribute('data-i')===sel.value)})}
  mark();
  var zone=document.getElementById('uzoneB'),inp=document.getElementById('finpB'),out=document.getElementById('pvoutB'),
      canvas=document.getElementById('pvCanvas'),ctx=canvas.getContext('2d'),warn=document.getElementById('pvwarnB'),
      reset=document.getElementById('pvreset'),last=null;
  sel.addEventListener('change',function(){mark();if(last)draw(last)});
  zone.addEventListener('dragover',function(e){e.preventDefault();zone.classList.add('drag')});
  zone.addEventListener('dragleave',function(){zone.classList.remove('drag')});
  zone.addEventListener('drop',function(e){e.preventDefault();zone.classList.remove('drag');if(e.dataTransfer.files[0])run(e.dataTransfer.files[0])});
  inp.addEventListener('change',function(){if(inp.files[0])run(inp.files[0])});
  reset.addEventListener('click',function(){out.style.display='none';zone.style.display='block';inp.value='';last=null});
  function msg(t){warn.className='pv-warn pw-warn';warn.innerHTML=t;zone.style.display='none';out.style.display='block';canvas.style.display='none'}
  function run(file){
    if(!/^image\//.test(file.type)){msg('<b>This checker reads JPG and PNG images only.</b> If your file is a PDF, that is fine: email it to us and we will check it for you.');return}
    var r=new FileReader();r.onload=function(e){var im=new Image();im.onload=function(){last=im;draw(im)};im.src=e.target.result};r.readAsDataURL(file);
  }
  function draw(img){
    canvas.style.display='';
    var s=SIZES[+sel.value],land=img.width>img.height,mw=land?s[3]:s[2],mh=land?s[2]:s[3];
    var sc=Math.min(520/img.width,1),w=canvas.width=Math.round(img.width*sc),h=canvas.height=Math.round(img.height*sc);
    ctx.drawImage(img,0,0,w,h);
    var pmm=w/(mw+6),bl=3*pmm,sf=8*pmm;
    ctx.save();
    ctx.fillStyle='rgba(220,50,50,.18)';ctx.fillRect(0,0,w,bl);ctx.fillRect(0,h-bl,w,bl);ctx.fillRect(0,bl,bl,h-2*bl);ctx.fillRect(w-bl,bl,bl,h-2*bl);
    ctx.strokeStyle='rgba(220,50,50,.9)';ctx.lineWidth=1.5;ctx.setLineDash([6,4]);ctx.strokeRect(bl,bl,w-bl*2,h-bl*2);
    ctx.strokeStyle='rgba(40,160,40,.9)';ctx.lineWidth=1.2;ctx.setLineDash([3,5]);ctx.strokeRect(sf,sf,w-sf*2,h-sf*2);
    ctx.restore();
    var needW=Math.round((mw+6)/25.4*300),needH=Math.round((mh+6)/25.4*300);
    var dpi=Math.round(Math.min(img.width/((mw+6)/25.4),img.height/((mh+6)/25.4)));
    var ratio=(img.width/img.height)/((mw+6)/(mh+6)),good=[],bad=[];
    if(dpi>=280)good.push('Sharp enough: about '+dpi+' DPI at '+s[0]+' size.');
    else if(dpi>=180)bad.push('A little soft: about '+dpi+' DPI at '+s[0]+' size. It will print, but fine text may not be crisp. Aim for '+needW+' x '+needH+' pixels.');
    else bad.push('Too small for '+s[0]+': about '+dpi+' DPI. It needs to be around '+needW+' x '+needH+' pixels. Your image is '+img.width+' x '+img.height+'.');
    if(ratio<.97||ratio>1.03)bad.push('The shape does not match '+s[0]+' ('+s[1]+' plus bleed). It would need to be cropped or have borders added.');
    else good.push('The shape matches '+s[0]+'.');
    var all=good.map(function(t){return '<div>&#10003; '+t+'</div>'}).join('')+bad.map(function(t){return '<div>&#9888; '+t+'</div>'}).join('');
    warn.className='pv-warn '+(bad.length?'pw-warn':'pw-ok');
    warn.innerHTML=all+'<div style="margin-top:.4rem">The red band is the 3 mm that gets trimmed off. Keep text and logos inside the green line.</div>';
    zone.style.display='none';out.style.display='block';
  }
}


/* ---------------------------------------------------------------
   OUR WORK — real Weis Printing jobs  [file, caption, category]
---------------------------------------------------------------- */
var WORK=[["sign-jake", "Name sign for a bar mitzvah", "signs"], ["sign-gaby", "Glitter-print name sign", "signs"], ["sign-oren", "Name sign above the sweets table", "signs"], ["sign-aliza", "Name sign for a bas mitzvah", "signs"], ["sign-jayde", "Name sign with a printed gradient", "signs"], ["sign-dahlia", "Name sign in a glitter print", "signs"], ["sign-joshua", "Name sign with matching labels", "signs"], ["sign-gavriel", "Gold name sign on the buffet", "signs"], ["sign-jonah-gabriel", "Two names for a twin bar mitzvah", "signs"], ["sign-kivi", "Name cut-out with balloons", "signs"], ["sign-mikee", "Name cut-out on the buffet table", "signs"], ["sign-shua", "Blue and gold name sign", "signs"], ["sign-nate", "Round basketball board", "signs"], ["sign-asher", "Hanging round name sign", "signs"], ["board-yehuda", "Mazel tov board for a balloon stand", "signs"], ["bentcher-gavi", "Bentcher card for a bar mitzvah", "bentchers"], ["bentcher-aden", "Bentchers on the table", "bentchers"], ["bentcher-wedding", "Wedding bentchers", "bentchers"], ["bentcher-foil", "Wedding bentcher with gold foil", "bentchers"], ["bentcher-nadav", "Bentchers set out on the tables", "bentchers"], ["label-dahlia", "Water bottle labels", "labels"], ["label-benji", "Water bottle label, 65 x 40 mm", "labels"], ["label-benji-square", "Water bottle label, 50 mm square", "labels"], ["label-eliya", "Floral water bottle labels", "labels"], ["label-twins", "Water bottle label for a twin bar mitzvah", "labels"], ["label-wraps", "Oval labels on wraps", "labels"], ["label-giftbox", "Labels for gift boxes", "labels"], ["label-drinks", "Labels for drinks", "labels"], ["label-napkin", "Name sticker on a place setting", "labels"], ["table-numbers", "Table numbers", "tables"], ["menu-arch", "Arch-shaped menus", "tables"], ["menu-arch-tables", "Menus along the tables", "tables"], ["place-surfboard", "Surfboard place cards", "tables"], ["menu-drinks", "Framed drinks menu", "tables"], ["menu-drinks-2", "Drinks menu at the bar", "tables"], ["seating-burgundy", "Seating board", "boards"], ["seating-arch", "Arch seating board", "boards"], ["welcome-arch", "Arch welcome board for a wedding", "boards"], ["boards-gary", "Seating chart and welcome board", "boards"], ["board-asher", "Signing board and welcome board", "boards"], ["welcome-wedding", "Wedding welcome board", "boards"], ["seating-arch-white", "Seating board", "boards"], ["welcome-floral", "Floral wedding welcome board", "boards"], ["seating-floral", "Matching floral seating chart", "boards"], ["wall-asher", "Printed feature wall", "boards"], ["surfboard-theme", "Surfboard theme: boards and welcome sign", "boards"], ["surfboard-large", "Full-size printed surfboard", "boards"]];
var WORKCATS=[["all", "All"], ["signs", "Name signs"], ["boards", "Boards & signs"], ["bentchers", "Bentchers"], ["labels", "Labels"], ["tables", "On the table"]];
function workRender(cat){
  var el=document.getElementById('work-all');if(!el)return;
  document.getElementById('work-chips').innerHTML=WORKCATS.map(function(c){return '<button class="est-chip'+(c[0]===cat?' on':'')+'" onclick="workRender(\''+c[0]+'\')">'+c[1]+'</button>'}).join('');
  el.innerHTML=WORK.filter(function(w){return cat==='all'||w[2]===cat}).map(function(w){return '<figure class="gal-i" onclick="lbOpen(this)"><img loading="lazy" src="img/real/'+w[0]+'.jpg" alt="'+esc(w[1])+'"><figcaption>'+esc(w[1])+'</figcaption></figure>'}).join('');
}
function lbOpen(fig){
  var im=fig.querySelector('img'),lb=document.getElementById('lb');
  lb.querySelector('img').src=im.src;lb.querySelector('p').textContent=im.alt;lb.classList.add('on');
}
function lbClose(){document.getElementById('lb').classList.remove('on')}
document.addEventListener('keydown',function(e){if(e.key==='Escape')lbClose()});

/* ---------------------------------------------------------------
   Fill in menus and listing pages once the page has loaded
---------------------------------------------------------------- */
function pagesInit(){
  var q=function(id){return document.getElementById(id)};
  if(q('occ-grid'))q('occ-grid').innerHTML=cardGrid(GROUPS.occasions);
  if(q('biz-grid'))q('biz-grid').innerHTML=cardGrid(GROUPS.business);
  if(q('com-grid'))q('com-grid').innerHTML=cardGrid(GROUPS.community);
  if(q('drop-svc'))q('drop-svc').innerHTML='<a href="javascript:void(0)" onclick="goTo(\'services\')"><b>All services</b></a>'+menuLinks(GROUPS.business.concat(GROUPS.community));
  if(q('drop-occ'))q('drop-occ').innerHTML='<a href="javascript:void(0)" onclick="goTo(\'jewish\')"><b>All occasions</b></a>'+menuLinks(GROUPS.occasions);
  estRender();fpInit();workRender('all');
  document.querySelectorAll('.chk input').forEach(function(c){c.addEventListener('change',function(){
    var all=document.querySelectorAll('.chk input'),n=document.querySelectorAll('.chk input:checked').length;
    q('chk-msg').textContent=n===all.length?'All ticked. Your file is ready to send.':n+' of '+all.length+' ticked.';
  })});
}
