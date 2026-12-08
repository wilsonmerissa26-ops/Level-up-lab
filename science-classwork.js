// Original workshop content and informal placement prompts for current Physical Science.
(() => {
  const C=window.LEVEL_UP_CONTENT;
  const second='SCI.MOTION.NEWTON_2', third='SCI.MOTION.NEWTON_3';
  const classRoot='https://classroom.google.com/c/ODY4MDAzODQwNDg4/a/';
  const assignment=(title,id,task)=>({title,url:classRoot+id+'/details',task});
  const graph=assignment('Week 14 Day 3 · Wind-up toy graph investigation','ODk4ODk4MzU5MTc5','Use your actual lab data. Label both axes with units, compare the slopes, and show your acceleration calculation.');
  const activities={
    [second]:{
      assignment:assignment('Week 15 Day 9 · Newton’s Second Law worksheet','ODI2OTE2NDEyNzY3','Open the worksheet. For each problem, circle the unknown. Show the rearranged equation, substitution and units.'),
      prompts:[['A 7 kg robot accelerates at 3 m/s² east. Enter its net force in newtons.','21'],['A cart accelerates at 4 m/s² under 36 N of net force. Enter its mass in kilograms.','9']]
    },
    'SCI.MOTION.FORCES':{
      assignment:assignment('Week 15 Day 8 · Force diagrams','OTAwMjM2MjE3NDM3','On the class worksheet, choose one object, label each force arrow, then show the net force and what it means for motion.'),
      prompts:[['Right is positive. A cart has 9 N right and 14 N left. Enter its signed horizontal net force in newtons.','-5'],['A cart already moves at a steady 4 m/s on a straight track. Enter its net force in newtons.','0'],['Which force acts downward on the cart: weight or normal force?','weight']]
    },
    [third]:{
      assignment:assignment('Week 15 Day 10 · Newton’s Third Law worksheet','OTAwNzA3NDIzNzcy','On your worksheet, label both objects in every interaction. Write who pushes whom and mark both force directions.'),
      prompts:[['A skater pushes a wall with 17 N. Enter the magnitude of the wall’s push on the skater in newtons.','17'],['Object A pulls object B. Which object feels the matching force from B? Type A or B.','a'],['A sled pushes a hand left. Which way does the hand push the sled? Type left or right.','right']]
    },
    'SCI.MOTION.POSITION_GRAPH':{assignment:graph,prompts:[['On a cumulative distance–time graph, distance changes from 3 m at 2 s to 15 m at 6 s. Enter speed in m/s.','3'],['The graph is flat from 6 s to 9 s. Enter the distance traveled during those three seconds in meters.','0']]},
    'SCI.MOTION.VELOCITY_GRAPH':{assignment:graph,prompts:[['A velocity–time graph rises from 2 m/s at 5 s to 14 m/s at 8 s. Enter acceleration in m/s².','4'],['The line stays flat at 6 m/s. Enter acceleration in m/s².','0']]},
    'SCI.MOTION.DISTANCE':{assignment:graph,prompts:[['Walk 10 m east and 4 m west. Enter the total distance in meters.','14'],['For the same trip, east is positive. Enter the signed displacement in meters.','6']]},
    'SCI.MOTION.ACCELERATION':{assignment:graph,prompts:[['A cart goes from +12 m/s at 3 s to +4 m/s at 7 s. Enter its signed acceleration in m/s².','-2'],['Another cart moves at constant velocity. Enter its acceleration in m/s².','0']]},
    'SCI.MOTION.LAB':{assignment:graph,additionalAssignment:assignment('Week 15 Day 6 · Acceleration and Free Fall Lab','ODk5Nzg1NTExMDg2','Check the lab itself and use your own measurements for the calculation and explanation.'),prompts:[['Three trials measure 12, 15 and 21 cm at the same time. Enter the mean in centimeters.','16'],['Enter the elapsed time in seconds between a 12-second reading and a 19-second reading.','7']]},
    'SCI.MOTION.MAGNETS':{
      assignment:assignment('DLD #2 · Electricity & Magnetism','ODk3MjEyMjg0MzU3','Open the teacher’s notes and Generators Virtual Lab. Record your actual observations and check the submission status.'),
      prompts:[['A steady magnet stays still beside a stationary coil. Enter the induced voltage in volts in this ideal setup.','0'],['Which device changes mechanical energy into electrical energy: motor or generator?','generator']]
    }
  };
  const example=(id,q,free,why,stage)=>({id,q,free,why,stage,performanceMode:'CALCULATION_APPLICATION'});
  const explanation=(id,q,rubric)=>({id,q,rubric,why:rubric.join(' '),stage:'GENERALIZE',performanceMode:'EXPLANATION'});
  const secondLawIntro = [
    ['Watch the carts','Make a prediction, then run the race. Watch how much speed each cart gains.'],
    ['Newton’s Second Law','With the same push, the heavier cart speeds up less. Push the same cart harder and it speeds up more.'],
    ['Mass','Mass tells how much matter an object contains.'],
    ['Net force','Net force is the overall push or pull after you combine all the forces on one object.']
  ];
  const concept = (id,q,choices,answer,why) => ({id,q,choices,answer,why,stage:'INDEPENDENT_CHECK',performanceMode:'CONCEPT_APPLICATION'});
  const secondLawConceptChecks = [
    {...explanation('NEWTON2-own-words-v1','In your own words, what is Newton’s Second Law? Explain what happens when you push harder and when you make the cart heavier.',[
      'With the same mass, a stronger net push makes the cart speed up faster.',
      'With the same net push, a heavier cart speeds up more slowly.'
    ]),parentReviewOnly:true},
    concept('NEWTON2-same-push-v1','An empty cart and a loaded cart start together with the same net push. Which speeds up faster?',
      ['The loaded cart','The empty cart','Both speed up at the same rate'],1,'The empty cart has less mass, so the same push speeds it up faster.'),
    concept('NEWTON2-double-push-v1','You push the same cart twice as hard. What happens to how fast it speeds up?',
      ['It speeds up at the same rate','It speeds up half as fast','It speeds up twice as fast'],2,'Doubling the net push doubles how fast the same cart speeds up.'),
    {...explanation('NEWTON2-loaded-truck-v1','The same truck gets the same net push when it is empty and when it is loaded. Why does it take longer to reach highway speed with the load?',[
      'The loaded truck has more mass.',
      'The same net push produces less acceleration, so it gains speed more slowly.'
    ]),parentReviewOnly:true}
  ];
  C.science.push({
    id:second,title:'Newton’s Second Law: Find Force or Mass',schoolTag:'Motion & Forces',stagedTeach:true,
    targetIds:['SCI.S8P3C.FORCE_MASS_ACCELERATION_EVIDENCE'],
    teach:[
      ...secondLawIntro,
      ['Find the net force','A 5 kg cart gains 2 m/s every second as it moves east. We know the cart’s mass and acceleration, and we want to find the net force.'],
      ['Find the mass','A 24 N net force makes the cart gain 3 m/s every second. In 24 = m × 3, what mass makes the equation true?'],
      ['Try a larger vehicle','You know the truck’s mass and how quickly it gains speed. Which quantity are you finding?'],
      ['Find the load from its motion','You know the total net force and how quickly the truck gains speed. What do you divide by to leave mass alone?'],
      ['Explain your choice','Ask what the problem gives you. Are you finding a total force or how many kilograms that force accelerates? Say why your operation fits before you calculate.']
    ],
    checks:[
      ...secondLawConceptChecks,
      example('NEWTON2-F-guided-v1','A 4 kg buggy accelerates at 3 m/s². Enter the magnitude of net force in newtons.','12','F = 4 × 3 = 12 N.','GUIDED_PRACTICE'),
      example('NEWTON2-M-fade-v1','A buggy accelerates at 5 m/s² under 35 N. Enter its mass in kilograms.','7','m = 35 ÷ 5 = 7 kg.','FADE_HELP'),
      example('NEWTON2-F-independent-v1','A 9 kg rover accelerates at 4 m/s². Enter the magnitude of net force in newtons.','36','F = 9 × 4 = 36 N.','INDEPENDENT_CHECK'),
      example('NEWTON2-M-independent-v1','A rover accelerates at 6 m/s² under 48 N. Enter its mass in kilograms.','8','m = 48 ÷ 6 = 8 kg.','INDEPENDENT_CHECK'),
      example('NEWTON2-F-mixed-v1','An 11 kg equipment cart accelerates at 2 m/s². Enter the magnitude of net force in newtons.','22','F = 11 × 2 = 22 N.','MIX_OLD_AND_NEW'),
      example('NEWTON2-M-mixed-v1','An equipment cart accelerates at 7 m/s² under 42 N. Enter its mass in kilograms.','6','m = 42 ÷ 7 = 6 kg.','MIX_OLD_AND_NEW'),
      explanation('NEWTON2-transfer-v1','A rescue sled accelerates at 7 m/s² west under 63 N west. Show how you find mass, include the unit, and verify by finding the net force again.',['Divide both sides of F = ma by a.','63 ÷ 7 = 9 kg.','9 × 7 = 63 N west.'])
    ]
  },{
    id:third,title:'Newton’s Third Law: Two Objects, One Interaction',schoolTag:'Motion & Forces',stagedTeach:true,
    targetIds:['SCI.S8P3B.NEWTON_LAWS'],
    teach:[
      ['Name both objects','Forces from an interaction come in pairs. If object A pushes or pulls on B, then B pushes or pulls on A with equal force in the opposite direction at the same time.'],
      ['I show · label both arrows','Draw a skater left of a wall. The skater pushes the wall to the right. Put the rightward arrow on the wall. The wall pushes the skater to the left. Put the leftward arrow on the skater.'],
      ['We try · identify the partner','A paddle pushes water backward. Point to the paddle and water. Name which object feels the opposite force. Water pushes the paddle forward. The pair acts on two objects.'],
      ['You explain · separate the laws','The two forces in a third-law pair belong to different objects. To find one object’s net force, collect forces acting on that object. Equal forces can cause different accelerations when the two objects have different masses.']
    ],
    checks:[
      example('NEWTON3-guided-v1','A hand presses a spring. What pushes back on the hand? Type one word.','spring','The spring pushes on the hand.','GUIDED_PRACTICE'),
      example('NEWTON3-fade-v1','A swimmer pushes the pool wall. What pushes back on the swimmer? Type wall or water for this interaction.','wall','The matching force comes from the wall.','FADE_HELP'),
      example('NEWTON3-independent-v1','A boot pushes the ground with 26 N. Enter the magnitude of the ground’s force on the boot in newtons.','26','The forces are equal in magnitude.','INDEPENDENT_CHECK'),
      explanation('NEWTON3-transfer-v1','A tow rope pulls a crate forward. Name and draw the matching force. Which object feels each force? Explain why both arrows belong on different diagrams.',['Rope pulls the crate forward.','Crate pulls the rope backward with equal magnitude.','The two forces act on different objects and belong on different free-body diagrams.'])
    ]
  });
  const ramps='SCI.MOTION.MECHANICAL_ADVANTAGE';
  C.science.push({
    id:ramps,title:'Mechanical Advantage: Choose a Ramp',schoolTag:'Force, Motion, and Simple Machines',stagedTeach:true,
    targetIds:[],
    teach:[
      ['Choose a route','Imagine loading the same heavy box into a truck. Which would take less pushing force: a short, steep ramp or a long, gentle ramp? Make a prediction.'],
      ['I show · trade force for distance','Both ramps lift the box to the same height. If we ignore friction, the longer ramp takes less pushing force because you apply that force over a longer distance.'],
      ['I show · use the ramp’s dimensions','A ramp is 6 meters long and rises 2 meters. Divide the distance you push along the ramp by the distance the box rises: 6 ÷ 2 = 3. That is the ideal mechanical advantage. Meters divided by meters cancel, so the answer has no unit.'],
      ['We try · compare the forces','You push with 20 newtons, and the machine delivers 60 newtons of output force. Divide output force by input force: 60 ÷ 20 = 3. That means the machine delivers three times the force you put in.']
    ],
    checks:[
      example('MA-ramp-guided-v1','A ramp is 8 meters long and rises 2 meters. Divide the ramp length by the vertical rise. What is its ideal mechanical advantage?','4','You push the box 8 meters along the ramp to raise it 2 meters. Divide 8 by 2 to get 4, with no unit.','GUIDED_PRACTICE'),
      example('MA-force-independent-v1','A machine delivers 72 newtons of output force when you put in 24 newtons. What is its mechanical advantage?','3','Divide the output force by the input force. 72 ÷ 24 = 3, and the newtons cancel.','INDEPENDENT_CHECK'),
      explanation('MA-ramp-transfer-v1','A stage crew can roll a speaker up either a short ramp or a long ramp to reach the same stage. Ignore friction. Which ramp takes less pushing force, and what does the crew have to do more of?',[
        'The longer ramp takes less pushing force.',
        'The crew pushes the speaker over a longer distance to reach the same height.'
      ])
    ]
  });
  const lessons=C.science.filter(lesson=>[second,third,ramps].includes(lesson.id));
  lessons.forEach(lesson=>{
    lesson.minutes='Work at your pace';
    lesson.unit='SCI.SCHOOL.MOTION';
  });

  const priorities=[second,'SCI.MOTION.FORCES',third,ramps,'SCI.MOTION.DISTANCE','SCI.MOTION.ACCELERATION',
    'SCI.MOTION.POSITION_GRAPH','SCI.MOTION.VELOCITY_GRAPH','SCI.MOTION.LAB','SCI.MOTION.MAGNETS'];
  const normalize=value=>String(value??'').trim().toLowerCase().replace(/^−/,'-').replace(/^(?:object )?([ab])[.]?$/,'$1');
  const units=[
    [/newtons/i,/^(?:n|newtons?)$/],
    [/kilograms/i,/^(?:kg|kilograms?)$/],
    [/centimeters/i,/^(?:cm|centimeters?)$/],
    [/m\/s²/i,/^(?:m\/s(?:²|\^?2)|meters per second squared)$/],
    [/m\/s/i,/^(?:m\/s|meters per second)$/],
    [/in meters/i,/^(?:m|meters?)$/],
    [/in seconds/i,/^(?:s|sec|seconds?)$/],
    [/in volts/i,/^(?:v|volts?)$/]
  ];
  const correct=(answer,expected,prompt)=>{
    const value=normalize(answer).replace(/[.!]$/,'');
    if(!/^-?\d+$/.test(expected))return value===expected;
    const match=/^([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*(.*)$/.exec(value);
    if(!match||Number(match[1].replaceAll(',',''))!==Number(expected))return false;
    return !match[2]||units.find(([questionUnit])=>questionUnit.test(prompt))?.[1].test(match[2])===true;
  };
  const check=(prompts,answers)=>prompts.map(([prompt,expected],index)=>correct(answers[index],expected,prompt));
  const passed=(state,id)=>(state.sessions||[]).some(session=>session.lessonId===id&&
    session.phase==='LESSON_PLACEMENT_RESULT'&&session.status==='COMPLETED'&&
    session.placement?.purpose==='LESSON_ROUTING_ONLY'&&session.placement.attempts?.length===activities[id]?.prompts.length&&
    session.placement.attempts.every(attempt=>attempt.correct===true&&attempt.selfReportedNoHelp===true));
  function delayedChecks(lesson,windowLabel){
    const n=({'Day 2':3,'Day 7':5,'Day 21':7})[windowLabel]||3;
    const item=(q,free,why,transfer=false)=>({q,free:String(free),why,transfer});
    if(lesson.id===ramps)return [
      item(`A ramp is ${n*3} meters long and rises 3 meters. What is its ideal mechanical advantage?`,n,'Divide the ramp length by the vertical rise. The meters cancel.'),
      item(`A machine delivers ${n*40} newtons when you put in ${n*10} newtons. What is its mechanical advantage?`,4,'Divide output force by input force. The newtons cancel.',true)
    ];
    return lesson.id===second?[
      item(`A ${n+10} kg delivery bot accelerates at 6 m/s². Find the magnitude of net force in newtons.`,(n+10)*6,'Multiply mass by acceleration.'),
      item(`A mine cart accelerates at ${n} m/s² west under ${n*12} N west. Find its mass in kilograms.`,12,'Divide magnitude of net force by acceleration.',true)
    ]:[
      item(`A cyclist pushes on a wall with ${n*9} N. What is the magnitude of the wall’s push, in newtons?`,n*9,'The two interaction forces have equal magnitudes.'),
      item(`In trial ${n}, a dock pushes a boat east. Which way does the boat push the dock? Type east or west.`,'west','The two forces act on different objects and point in opposite directions.',true)
    ];
  }
  function diagram(id,index){
    if(id===second){
      const findMass=index===2||index===4;
      const big=index>=3;
      return `<figure class="motion-figure"><svg width="560" height="180" viewBox="0 0 560 180" role="img" aria-label="${!big?(findMass?'Unknown mass, 24 newtons east and 3 meters per second squared east.':'5 kilograms and 2 meters per second squared east.'):findMass?'The truck has unknown mass. Net force is 120,000 newtons east and acceleration is 6 meters per second squared east.':'The truck has a mass of 20,000 kilograms. Acceleration is 4 meters per second squared east.'}"><rect x="75" y="70" width="205" height="62" rx="8" fill="#0e7490"/><path d="M280 92h42l25 22v18h-67Z" fill="#0e7490"/><circle cx="116" cy="139" r="13" fill="#475569"/><circle cx="307" cy="139" r="13" fill="#475569"/><text x="178" y="108" fill="white" text-anchor="middle">${findMass?'Mass ?':big?'20,000 kg':'5 kg'}</text><g fill="none" stroke="currentColor" stroke-width="4"><path d="M350 107h155m-15-10l15 10-15 10"/><path d="M345 53h155m-15-10l15 10-15 10"/></g><g fill="currentColor" text-anchor="middle"><text x="420" y="34">${findMass?big?'a = 6 m/s²':'a = 3 m/s²':big?'a = 4 m/s²':'a = 2 m/s²'}</text><text x="425" y="89">${findMass?big?'F = 120,000 N':'F = 24 N':'Net force ?'}</text></g></svg></figure>`;
    }
    if(id===third)return '<figure class="motion-figure"><svg viewBox="0 0 450 120" role="img" aria-label="The wall pushes the skater left. The skater pushes the wall right. The arrows have equal lengths and act on different objects."><g fill="currentColor" text-anchor="middle"><text x="110" y="95">Skater</text><text x="340" y="95">Wall</text></g><path d="M150 50H60m16-12L60 50l16 12M300 50h90m-16-12l16 12-16 12" stroke="currentColor" fill="none" stroke-width="5"/></svg><figcaption>Equal-length arrows. The receiving object is named below each arrow.</figcaption></figure>';
    return '';
  }
  const results=['F = m × a. With the same net force, a heavier cart accelerates less. F is net force, m is mass, and a is the change in velocity each second.',
    'Newton’s law says that net force equals mass times acceleration. Multiply the mass of 5 kilograms by the acceleration of 2 meters per second squared. F = 5 × 2 = 10 N east. The net force points east because the cart is gaining speed in that direction.','The net force is 24 newtons, and the acceleration is 3 meters per second squared. So the mass times 3 must equal 24. Divide both sides by a to leave m alone. The mass is 8 kilograms because 24 divided by 3 is 8. To check, multiply 8 by 3 to get 24 newtons.',
    'F = 20,000 × 4 = 80,000 N','120,000 ÷ 6 = 20,000 kg. Check: 20,000 × 6 = 120,000 N.',
    'Find force: multiply m × a. Find mass: divide F ÷ a.'];
  function secondLawReadout(index,revealed){
    if(index===3)return 'Imagine a cart that is standing still and two people who start pushing it. One pushes it to the right with 8 newtons of force, and the other pushes it to the left with 3 newtons of force. The push to the left cancels out 3 of the 8 newtons pushing to the right. That leaves a net force of 5 newtons to the right, so the cart starts moving to the right.';
    const exampleIndex=secondLawExampleIndex(index);
    return revealed||exampleIndex===5?results[exampleIndex]||'':'';
  }
  const secondLawExampleIndex=index=>index===0?0:index-secondLawIntro.length+1;
  function secondLawScreen(index,revealed){
    if(index===0)return window.LEVEL_UP_VISUAL_TEACHING.cartRace(3,9,'<p>Acceleration tells how much velocity changes each second. A cart gaining 3 m/s each second has an acceleration of 3 m/s².</p>',true);
    const exampleIndex=secondLawExampleIndex(index);
    const picture=exampleIndex>0&&exampleIndex<5?diagram(second,exampleIndex):'';
    const readout=secondLawReadout(index,revealed);
    return picture+(readout?`<p class="model-result">${readout}</p>`:'');
  }
  window.LEVEL_UP_SCIENCE_CLASSWORK={get:id=>activities[id],priorities,check,correct,passed,lessons,delayedChecks,diagram,secondLawExampleIndex,secondLawScreen,secondLawReadout};
})();
