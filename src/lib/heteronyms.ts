// English words whose pronunciation depends on meaning. CMUdict also lists free variants
// ("the", "hello", "either"); those must not trigger a context check, hence this list. Heteronyms with only one CMUdict entry
// ("house", "row", "used") cannot be told apart and are left out.
export const HETERONYMS = new Set(
  `abuse abuses aged alternate articulate associate associates attribute attributes august bass bow
bowed bowing bows close closer combat combine compact compound compounds compress conduct conflict
conflicts console content contents contest contests contract contracts converse convert converts
convict convicts coordinate coordinates decrease decreases defect defects delegate delegates
deliberate desert deserts digest dove duplicate elaborate escort estimate estimates excuse excuses
extract extracts graduate graduates houses import imports impact impacts incense incline increase
increases insert inserts insult insults intimate invalid lead learned live minute moderate
moderates object objects perfect permit permits pervert polish present presents produce progress
project projects protest protests read rebel rebels record records refund refunds refuse reject
rejects resume resumes separate separates sow subject subjects survey surveys suspect suspects
tear tears tearing torment transfer transfers transport transports upset use uses wind winds wound`.split(/\s+/),
);
