export const twinSupply={
  causes:{mode:"custom" as const,events:[
    {name:"Shared supply",cost:8,wires:[90,155,171,172]},
    {name:"Primary meter",cost:5,wires:[90,171]},
    {name:"Reserve meter",cost:4,wires:[155,172]}
  ]},
  protection:{
    tolerance:9,
    also:[
      {focus:"primary.motor.armature.loss",to:"primary.cooling.loss",tolerance:9},
      {focus:"reserve.motor.armature.loss",to:"reserve.cooling.loss",tolerance:9}
    ],
    controls:[
      {name:"Split supply",cost:3,events:[0]},
      {name:"Duplicate primary meter",cost:4,events:[1]},
      {name:"Duplicate reserve meter",cost:2,events:[2]},
      {name:"Shield primary lead",cost:6,wires:[171]},
      {name:"Shield reserve lead",cost:7,wires:[172]},
      {name:"Independent cooling readout",cost:2,wires:[90,155]}
    ]
  }
};