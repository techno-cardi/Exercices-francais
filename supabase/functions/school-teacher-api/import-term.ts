// La seule préférence est un choix validé par le serveur dans le journal
// des opérations DÉJÀ confirmées. Aucun appel d'écriture après la transaction.
export const allowedTerms = [1,2,3];

export function checkedTerm(value:any, fail:any):number|null {
  if (value == null || (typeof value==='string' && !value.trim())) return null;
  if (!['string','number'].includes(typeof value) ||
      !allowedTerms.some(n => String(n)===String(value).trim())) {
    fail('Étape invalide. Vérifie le fichier ou choisis une étape valide.',409);
  }
  return Number(value);
}

export function applyImportTerms(items:any[], year:number, choice:any, fail:any) {
  const decision:any = {year,remember:false};
  let used = false;
  for (const {assignment,source,only} of items) {
    if (!assignment) continue; // Une association ne modifie jamais la destination.
    const explicit = checkedTerm(source,fail);
    if (explicit!=null) {assignment.term=explicit;continue;}
    const exception = checkedTerm(only,fail);
    if (exception!=null) {assignment.term=exception;continue;}
    if (!choice) continue; // Compatibilité avec les anciens clients, sans mémorisation.
    const term = checkedTerm(choice.term,fail);
    if (term==null || typeof choice.once!=='boolean') fail('Choisis une étape pour cet import.',409);
    assignment.term=term;
    used=true;
    decision.term=term;
  }
  if (used && !choice.once) decision.remember=true;
  return decision;
}

export async function readImportTerm(db:any, token:string, body:any, deps:any) {
  const teacher=await deps.teacherFromToken(db,token);
  const {year}=await deps.yearContext(db,body.schoolYear,{write:true,external:true});
  // Ne récupérer que le numéro. Jamais le contenu des copies ou des demandes.
  async function last(legacy:boolean){
    const path=legacy?'plan->newAssignment':'request->importTerm';
    let query=db.from('school_assignment_operations').select('value:'+path+'->>term')
      .eq('teacher_email',teacher.email).eq('status','confirmed')
      .in('kind',legacy?['formative_import']:['formative_import','mozaik_metadata'])
      .eq(path+'->>'+(legacy?'school_year':'year'),String(year))
      .in(path+'->>term',allowedTerms.map(String));
    query=legacy?query.is('request->importTerm',null):query.eq('request->importTerm->>remember','true');
    const {data,error}=await query.order('confirmed_at',{ascending:false,nullsFirst:false})
      .order('id',{ascending:false}).limit(1);
    if(error)deps.fail('Lecture de l’étape impossible. Réessaie ou sélectionne-la manuellement.',503);
    const term=Number(data?.[0]?.value);
    return allowedTerms.includes(term)?term:null;
  }
  return {year,terms:allowedTerms,term:(await last(false))??(await last(true))};
}
