/** Public presets for the anonymous cafe demo. The API independently runs the selected preset. */
export const cafeDemoChoices=Object.freeze([
  Object.freeze({id:'nearby',title:'Предложить комбо студентам рядом с кофейней',
    decision:Object.freeze({audience:'students',channel:'local',offer:'combo',budget:3200,retention:'none',strategy:'balanced'})}),
  Object.freeze({id:'wide',title:'Показать рекламу авторского кофе офисным сотрудникам',
    decision:Object.freeze({audience:'office',channel:'social',offer:'quality',budget:9000,retention:'none',strategy:'growth'})}),
]);
