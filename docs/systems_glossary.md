# System dynamics glossary

<!-- Generated from src/domain/dynamics/vocabulary.ts by scripts/systems-glossary.mts. Do not edit by hand. -->

The vocabulary Pipes uses for systems, loops and agent graphs (ADR 0004). Every definition is written in Pipes' own words.
Terms marked Pipes are Pipes' extensions to the reference vocabulary.

Reference vocabulary: Ford, D. N. (2019). A system dynamics glossary. System Dynamics Review, 35(4), 369-379. https://doi.org/10.1002/sdr.1641

## Structure

The parts a model is drawn with.

### Stock

A quantity that accumulates: it holds the integral of what flows in minus what flows out, and it is the system's memory of its past.

- Also called: level, state variable, accumulation
- Notation: A rectangle.
- In Pipes: Node: `stock`
- Related: Flow, Net flow equation, Accumulation, Conservation of material
- Id: `stock`

### Flow

A rate of change that moves material into or out of a stock per unit of time.

- Also called: rate
- Notation: A valve on a double-line pipe.
- In Pipes: Node: `flow`
- Related: Stock, Inflow, Outflow, Material link
- Id: `flow`

### Inflow

A flow that adds to a stock.

- Notation: A pipe whose arrowhead ends at the stock.
- In Pipes: Analysis: `flow direction into a stock`
- Related: Flow, Outflow, Net flow equation
- Id: `inflow`

### Outflow

A flow that drains a stock.

- Notation: A pipe that leaves the stock.
- In Pipes: Analysis: `flow direction out of a stock`
- Related: Flow, Inflow, Net flow equation
- Id: `outflow`

### Source and sink

Where material comes from or goes to outside the model boundary. Its contents are not tracked, so it marks an assumption that supply or capacity is unlimited.

- Also called: source, sink, cloud
- Notation: A cloud at the open end of a pipe.
- In Pipes: Node: `cloud`
- Related: Model boundary, Flow
- Id: `cloud`

### Auxiliary

A variable computed afresh at every moment from other variables. It holds no memory; it breaks a flow's equation into parts people can read.

- Also called: converter, auxiliary variable
- Notation: A circle, or a bare name.
- In Pipes: Node: `auxiliary`
- Related: Constant, Information link, Table function
- Id: `auxiliary`

### Constant

A value that does not change during a simulation run. Policies and assumptions are often constants a person can vary between runs.

- Also called: parameter, exogenous constant
- Notation: A small diamond or a bare name.
- In Pipes: Node: `constant`
- Related: Auxiliary, Sensitivity analysis, Policy
- Id: `constant`

### Information link

A connection that carries a value to where a decision or calculation uses it. Reading a value does not deplete it, so nothing is conserved along it.

- Also called: connector, information connection
- Notation: A thin single-line arrow.
- In Pipes: Link: `information`
- Related: Material link, Causal link, Bounded rationality
- Id: `information-link`

### Material link

The pipe that carries a conserved quantity from one stock or cloud to another through a flow. What leaves one end arrives at the other.

- Also called: conserved link, material connection, pipe
- Notation: A double-line pipe.
- In Pipes: Link: `material`
- Related: Information link, Conservation of material, Flow
- Id: `material-link`

### Causal link

An arrow saying one variable influences another, with a polarity that says in which direction.

- Also called: causal arrow, influence
- Notation: An arrow from cause to effect, marked + or -.
- In Pipes: Link: `polarity on every edge`
- Related: Link polarity, Causal loop diagram
- Id: `causal-link`

### Link polarity

Whether an effect moves the same way as its cause (positive, or s for same) or the opposite way (negative, or o for opposite), all else equal. For a flow into a stock, positive means the flow adds to it.

- Also called: polarity, s and o
- Notation: + or - (or s and o) near the arrowhead.
- In Pipes: Link: `polarity`
- Related: Causal link, Loop polarity
- Id: `link-polarity`

### Causal loop diagram

A map of variables joined by causal links, used to show feedback loops without separating stocks from flows.

- Also called: CLD, influence diagram
- In Pipes: Analysis: `causal graph derived from a model`
- Related: Stock and flow diagram, Feedback loop
- Id: `causal-loop-diagram`

### Stock and flow diagram

A map that draws stocks, the flows that change them and the information that drives the flows, so it can be simulated.

- Also called: SFD, stock flow diagram
- In Pipes: Node: `the model graph`
- Related: Causal loop diagram, Stock, Flow
- Id: `stock-and-flow-diagram`

### Variable

Any named quantity in a model: a stock, a flow, an auxiliary or a constant.

- In Pipes: Node: `any node with a value`
- Related: Stock, Flow, Auxiliary, Constant
- Id: `variable`

### Equation

The rule that gives a flow or auxiliary its value from the variables linked into it.

- Also called: formula
- In Pipes: Simulation: `expression`
- Related: Unit consistency, Information link
- Id: `equation`

### Initial value

The amount a stock holds when a simulation starts.

- Also called: initial condition
- In Pipes: Simulation: `stock.initial`
- Related: Stock, Equilibrium
- Id: `initial-value`

### Table function

A nonlinear relationship given as a curve through points rather than a formula. Between points the value is interpolated; beyond the ends it holds the end value.

- Also called: graphical function, lookup, lookup table
- Notation: A small curve drawn in the variable.
- In Pipes: Simulation: `auxiliary.table`
- Related: Nonlinearity, Auxiliary
- Id: `table-function`

## Feedback

Loops, their polarity and which of them is in control.

### Feedback loop

A closed chain of causal links in which a change in one variable comes back, through the others, to affect itself.

- Also called: loop, feedback, closed loop
- In Pipes: Analysis: `findLoops`
- Related: Reinforcing loop, Balancing loop, Loop polarity
- Id: `feedback-loop`

### Reinforcing loop

A loop that amplifies change: a rise produces a further rise and a fall a further fall. It has an even number of negative links.

- Also called: positive loop, positive feedback, R loop, self-reinforcing loop
- Notation: R, or +, in the loop's centre with an arrow showing its direction.
- In Pipes: Analysis: `loop polarity R`
- Related: Balancing loop, Exponential growth, Loop polarity
- Id: `reinforcing-loop`

### Balancing loop

A loop that counteracts change and pulls a variable toward a goal or limit. It has an odd number of negative links.

- Also called: negative loop, negative feedback, B loop, goal-seeking loop
- Notation: B, or -, in the loop's centre with an arrow showing its direction.
- In Pipes: Analysis: `loop polarity B`
- Related: Reinforcing loop, Goal seeking, Loop polarity
- Id: `balancing-loop`

### Loop polarity

Whether a loop reinforces or balances. It is the product of its link polarities: an odd number of negative links makes the loop balancing, an even number makes it reinforcing.

- In Pipes: Analysis: `loopPolarity`
- Related: Link polarity, Reinforcing loop, Balancing loop
- Id: `loop-polarity`

### Loop dominance

Which loop, at a given time, accounts for most of a system's behaviour. Pipes measures it as each loop's share of the change in the stocks' net flows.

- Also called: dominant loop
- In Pipes: Analysis: `loopDominance`
- Related: Shift in loop dominance, Feedback loop
- Id: `loop-dominance`

### Shift in loop dominance

A change over time in which loop is dominant. It is why a system can grow and then level off, or rise and then fall, with no change in its structure.

- Also called: dominance shift
- In Pipes: Analysis: `dominance phases`
- Related: Loop dominance, S-shaped growth, Nonlinearity
- Id: `shift-in-dominance`

### Loop gain

How strongly a loop passes a change around itself: the product of the sensitivities of its links.

- In Pipes: Analysis: `loop score`
- Related: Loop dominance, Feedback loop
- Id: `loop-gain`

### Open loop

A view of a system in which decisions do not respond to their own consequences. Most real systems are not open loop; models drawn that way miss side effects.

- Also called: open-loop thinking
- In Pipes: Explained, not computed: A description of a viewpoint, not a structure to compute.
- Related: Feedback loop, Endogenous
- Id: `open-loop`

### Simultaneous equations

A loop of variables that depend on each other at the same instant with no stock in between. It cannot be computed step by step, so Pipes refuses it until a stock or a delay breaks it.

- Also called: algebraic loop, simultaneity
- In Pipes: Validation: `algebraic_loop`
- Related: Stock, Delay
- Id: `algebraic-loop`

## Delays

Time between a cause and its effect.

### Delay

A process whose output lags behind its input. Inside every delay is a stock, which is why delays can create oscillation.

- Also called: lag, time delay
- Notation: Two short parallel strokes across a link.
- In Pipes: Link: `delay`
- Related: Material delay, Information delay, Delay mark, Time constant
- Id: `delay`

### Delay mark

The two short strokes drawn across a causal link to say its effect arrives late.

- Also called: delay marker
- Notation: ||
- In Pipes: Link: `delay`
- Related: Delay, Causal link
- Id: `delay-mark`

### Material delay

A delay in a flow of conserved material. What is in transit is held inside the delay and counted, so nothing is lost on the way.

- Also called: conserved delay, physical delay
- In Pipes: Link: `delay on a material link`
- Related: Information delay, Pipeline delay, Conservation of material
- Id: `material-delay`

### Information delay

A delay in perceiving or reporting a value, such as an average that catches up gradually. Nothing is conserved: the delayed value is a belief about the input.

- Also called: perception delay, smoothing
- In Pipes: Link: `delay on an information link`
- Related: Material delay, Smoothing
- Id: `information-delay`

### First-order delay

A delay with one internal stock that drains in proportion to its contents. Its output responds at once to a change and then closes the gap exponentially.

- Also called: exponential delay, delay1
- In Pipes: Simulation: `delay order 1`
- Related: Third-order delay, Smoothing, Time constant
- Id: `first-order-delay`

### Third-order delay

Three first-order delays in a chain, each with a third of the total time. Its output barely moves at first and then rises in an S shape, which suits processes such as shipping or construction.

- Also called: delay3, higher-order delay
- In Pipes: Simulation: `delay order 3`
- Related: First-order delay, Pipeline delay
- Id: `third-order-delay`

### Higher-order delay

A delay built from several first-order stages. The more stages, the closer the output comes to a pure time shift of the input.

- In Pipes: Simulation: `delay order 3 or pipeline`
- Related: Third-order delay, Pipeline delay
- Id: `higher-order-delay`

### Pipeline delay

A delay that passes its input through unchanged after a fixed time, like goods on a conveyor. It is the limit of a delay with infinitely many stages.

- Also called: fixed delay, infinite-order delay, conveyor
- In Pipes: Simulation: `delay order pipeline`
- Related: Higher-order delay, Material delay
- Id: `pipeline-delay`

### Smoothing

Forming a gradually adjusting average of a value, as people do when they perceive a trend. Pipes treats it as a first or third order information delay.

- Also called: exponential smoothing, smooth, averaging
- In Pipes: Simulation: `information delay`
- Related: Information delay, First-order delay
- Id: `smoothing`

### Time constant

The characteristic time of a delay or adjustment. For a first-order process, about 63 percent of a step change has passed through after one time constant.

- Also called: average delay time, delay time
- In Pipes: Link: `delay.time`
- Related: Adjustment time, First-order delay
- Id: `time-constant`

### Adjustment time

How long a decision maker takes to close a gap between a goal and the actual state. The corrective flow is the gap divided by this time.

- Also called: adjustment delay
- In Pipes: Simulation: `equation (gap / time)`
- Related: Time constant, Goal seeking, Balancing loop
- Id: `adjustment-time`

## Accumulation

How stocks fill, drain and come to rest.

### Accumulation

The building up or draining down of a stock as its flows act over time.

- Also called: integration
- In Pipes: Simulation: `integration`
- Related: Stock, Net flow equation
- Id: `accumulation`

### Net flow equation

A stock's rate of change equals the sum of its inflows minus the sum of its outflows. Integrated over time, it gives the stock's value.

- Also called: net rate, stock equation, net flow
- Notation: d(Stock)/dt = Inflows - Outflows
- In Pipes: Simulation: `dStock/dt`
- Related: Stock, Inflow, Outflow
- Id: `net-flow`

### Conservation of material

What a material link carries is neither created nor destroyed on the way: it leaves a stock or a source and arrives in another stock or a sink. Pipes checks the change in stocks against the integrated flows.

- Also called: conservation, conserved flow
- In Pipes: Validation: `conservation property`
- Related: Material link, Source and sink
- Id: `conservation`

### Equilibrium

A condition in which every stock's net flow is zero, so nothing changes. Static when the flows themselves are zero, dynamic when inflows and outflows are equal but not zero.

- Also called: balance
- In Pipes: Analysis: `behaviour mode equilibrium`
- Related: Static equilibrium, Dynamic equilibrium, Steady state
- Id: `equilibrium`

### Static equilibrium

Equilibrium in which every flow is zero.

- In Pipes: Analysis: `equilibrium with zero flows`
- Related: Equilibrium, Dynamic equilibrium
- Id: `static-equilibrium`

### Dynamic equilibrium

Equilibrium in which material keeps moving, but each stock's inflows exactly match its outflows.

- In Pipes: Analysis: `equilibrium with nonzero flows`
- Related: Equilibrium, Static equilibrium
- Id: `dynamic-equilibrium`

### Steady state

A condition a system settles into and stays in once its transient behaviour has passed. Often used to mean equilibrium; it can also mean a steady pattern such as a sustained cycle.

- Also called: steady state
- In Pipes: Analysis: `behaviour mode equilibrium`
- Related: Equilibrium, Transient behaviour
- Id: `steady-state`

### Transient behaviour

Behaviour on the way from one condition to another, before a steady state is reached.

- In Pipes: Analysis: `behaviour before settling`
- Related: Steady state
- Id: `transient`

### Initialising in equilibrium

Starting every stock where its net flow is zero, so any behaviour that follows comes from a deliberate test input rather than from the starting point.

- Also called: equilibrium initialisation
- In Pipes: Simulation: `delays start in equilibrium`
- Related: Equilibrium, Initial value
- Id: `initialisation-in-equilibrium`

## Behaviour

The shapes a quantity traces over time.

### Behaviour mode

A characteristic shape a quantity traces over time, such as growth, goal seeking or oscillation. Each comes from a recognisable feedback structure.

- Also called: mode of behaviour, behavior mode
- In Pipes: Analysis: `classifyBehaviour`
- Related: Reference mode, Behaviour-over-time graph
- Id: `behaviour-mode`

### Exponential growth

Growth whose rate rises in proportion to the quantity itself, the signature of a dominant reinforcing loop.

- Also called: compounding
- In Pipes: Analysis: `mode growth`
- Related: Reinforcing loop, Doubling time
- Id: `exponential-growth`

### Doubling time

How long an exponentially growing quantity takes to double: about 70 divided by its growth rate in percent per time unit.

- Also called: rule of 70
- In Pipes: Explained, not computed: Derived by reading a run; not computed as a separate output.
- Related: Exponential growth
- Id: `doubling-time`

### Goal seeking

Movement toward a goal or limit that slows as the gap closes, the signature of a dominant balancing loop.

- Also called: exponential approach, asymptotic approach
- In Pipes: Analysis: `mode goal_seeking`
- Related: Balancing loop, Adjustment time
- Id: `goal-seeking`

### Oscillation

Repeated rising and falling around a level, produced by a balancing loop with a significant delay.

- Also called: cycles, fluctuation
- In Pipes: Analysis: `mode oscillation`
- Related: Balancing loop, Delay, Overshoot and oscillation
- Id: `oscillation`

### S-shaped growth

Growth that starts exponentially and then levels off at a limit, as dominance shifts from a reinforcing loop to a balancing one.

- Also called: logistic growth, sigmoid growth
- In Pipes: Analysis: `mode s_shaped`
- Related: Shift in loop dominance, Limits to growth
- Id: `s-shaped-growth`

### Overshoot and collapse

Growth that goes past what its carrying capacity can sustain and then falls, because the growth itself eroded the capacity.

- Also called: boom and bust
- In Pipes: Analysis: `mode overshoot_and_collapse`
- Related: Tragedy of the commons, Carrying capacity
- Id: `overshoot-and-collapse`

### Overshoot and oscillation

Growth that passes its limit and then cycles around it, because the limit acts on the system only after a delay.

- In Pipes: Analysis: `mode overshoot_and_oscillation`
- Related: Oscillation, S-shaped growth, Delay
- Id: `overshoot-and-oscillation`

### Carrying capacity

The level of a stock that its environment can sustain. A limit that a balancing loop enforces.

- Also called: limit, capacity
- In Pipes: Template: `limits-to-growth`
- Related: S-shaped growth, Overshoot and collapse
- Id: `carrying-capacity`

### Reference mode

The pattern over time a model is meant to explain, drawn from data or from the people who know the problem, before the model is built.

- Also called: reference behaviour pattern
- In Pipes: Explained, not computed: Stored on a model as a sketch to compare with; not yet scored against runs.
- Related: Behaviour-over-time graph, Behaviour mode
- Id: `reference-mode`

### Behaviour-over-time graph

A chart of one or more quantities against time. The run view draws one for every simulation.

- Also called: BOT graph, time plot, graph over time
- In Pipes: Simulation: `run series`
- Related: Reference mode, Behaviour mode
- Id: `behaviour-over-time-graph`

### Counterintuitive behaviour

Behaviour that runs against what intuition about the parts would predict, often because of delays, nonlinearities and feedback between them.

- Also called: counter-intuitive behavior
- In Pipes: Explained, not computed: A judgement a person makes about a run.
- Related: Policy resistance, Unintended consequences
- Id: `counterintuitive-behaviour`

## Modelling

How a model is scoped, drawn and argued about.

### Endogenous

Generated inside the model's boundary by its own feedback structure. System dynamics tries to explain behaviour endogenously.

- Also called: endogenous variable, endogenous point of view
- In Pipes: Analysis: `variables on a loop`
- Related: Exogenous, Model boundary
- Id: `endogenous`

### Exogenous

Given from outside the model, not affected by anything inside it. Constants and time-driven inputs are exogenous.

- Also called: exogenous variable, driver
- In Pipes: Analysis: `variables on no loop`
- Related: Endogenous, Model boundary
- Id: `exogenous`

### Model boundary

The line between what a model computes and what it takes as given. Sources and sinks sit on it.

- Also called: boundary
- In Pipes: Analysis: `boundary chart`
- Related: Model boundary chart, Source and sink, Endogenous
- Id: `model-boundary`

### Model boundary chart

A table that lists which variables are endogenous, which are exogenous and which were left out on purpose.

- Also called: boundary chart
- In Pipes: Analysis: `boundaryChart`
- Related: Model boundary, Endogenous, Exogenous
- Id: `boundary-chart`

### Sector

A part of a model that groups the variables of one subsystem, such as production or the workforce.

- Also called: subsystem, module, view
- In Pipes: Node: `system node`
- Related: Subsystem diagram, System node
- Id: `sector`

### Subsystem diagram

A diagram of a model's sectors and the material and information that pass between them, without their inner detail.

- Also called: sector diagram, subsystem chart
- In Pipes: Node: `system nodes and their ports`
- Related: Sector, System node
- Id: `subsystem-diagram`

### Mental model

The picture of a system a person carries and decides by. It is partial and largely implicit; models make it explicit so it can be tested.

- In Pipes: Explained, not computed: Held by people; a model is its explicit form.
- Related: Bounded rationality, Decision rule
- Id: `mental-model`

### Dynamic hypothesis

A proposed explanation of a reference mode in terms of feedback structure, stated so a model can test it.

- In Pipes: Explained, not computed: A claim a model is built to test.
- Related: Reference mode, Feedback loop
- Id: `dynamic-hypothesis`

### Aggregation

Treating many individual items as one stock or flow, such as all employees as a workforce. It is chosen to fit the question, not the data.

- Also called: level of aggregation
- In Pipes: Explained, not computed: A modelling choice; the engine computes whatever level of aggregation is drawn.
- Related: Stock, Sector
- Id: `aggregation`

### Model purpose

The question a model is built to answer. Boundary, aggregation and validity are all judged against it.

- Also called: problem statement
- In Pipes: Explained, not computed: Recorded as a model's description.
- Related: Model boundary, Aggregation
- Id: `purpose`

### System

A set of parts joined by flows of material and information so that together they produce behaviour none of them produces alone.

- In Pipes: Node: `a model graph`
- Related: System node, Feedback loop
- Id: `system`

### Structure drives behaviour

The principle that a system's pattern of behaviour comes from its feedback structure more than from external events.

- Also called: structure determines behavior
- In Pipes: Explained, not computed: The principle behind the whole method.
- Related: Endogenous, Feedback loop
- Id: `structure-behaviour`

### Nonlinearity

A relationship whose strength depends on where the system is. Nonlinearities are why loop dominance can shift.

- Also called: nonlinear relationship
- In Pipes: Simulation: `table functions and nonlinear equations`
- Related: Table function, Shift in loop dominance
- Id: `nonlinearity`

## Decisions

How the actors inside a system choose what to do.

### Policy

The rule an actor uses to turn information into action. In a model it is the equation of a flow that someone controls.

- Also called: decision rule
- In Pipes: Node: `agent node, or a flow equation`
- Related: Decision rule, Leverage point
- Id: `policy`

### Decision rule

The explicit way a decision is made from the information available. Pipes draws it as an agent node that reads its information links and sets a flow or auxiliary.

- Also called: decision function
- In Pipes: Node: `agent`
- Related: Policy, Bounded rationality, Agent node
- Id: `decision-rule`

### Bounded rationality

Decisions are made with limited information, time and attention, so they can be sensible locally and still produce poor results for the whole system. An agent node sees only its information links.

- Also called: intended rationality
- In Pipes: Validation: `agent reads only linked inputs`
- Related: Decision rule, Mental model
- Id: `bounded-rationality`

### Goal

The state a decision maker is trying to reach. A balancing loop compares it with the actual state.

- Also called: desired state, target
- In Pipes: Node: `constant or stock`
- Related: Gap, Goal seeking, Eroding goals
- Id: `goal`

### Gap

The difference between a goal and the actual state, which drives corrective action.

- Also called: discrepancy, error
- In Pipes: Node: `auxiliary`
- Related: Goal, Adjustment time
- Id: `gap`

### Leverage point

A place in a system where a small change produces a large and lasting change in behaviour. Often far from where the symptoms appear.

- Also called: high leverage
- In Pipes: Explained, not computed: Suggested by loop dominance; judged by people.
- Related: Policy, Loop dominance
- Id: `leverage-point`

### Policy resistance

The tendency of a system to defeat an intervention because other actors' balancing loops push back against it.

- In Pipes: Explained, not computed: Seen in runs; not detected automatically.
- Related: Fixes that fail, Unintended consequences
- Id: `policy-resistance`

### Unintended consequences

Effects of an action beyond what it was meant to do, often delayed and often working against its purpose.

- Also called: side effects
- In Pipes: Explained, not computed: Shown by archetype templates; not detected automatically.
- Related: Fixes that fail, Policy resistance
- Id: `unintended-consequences`

## Simulation

How a model is computed forward in time.

### Simulation

Computing a model forward in time, step by step, from its stocks' initial values.

- In Pipes: Simulation: `simulate`
- Related: Time step, Integration method
- Id: `simulation`

### Time step

The interval between computed points, written DT. Smaller steps are more accurate and slower.

- Also called: DT, delta time, solution interval
- In Pipes: Simulation: `time.dt`
- Related: Integration method
- Id: `time-step`

### Integration method

How stocks are advanced over one time step. Pipes offers Euler and fourth-order Runge-Kutta.

- Also called: numerical integration
- In Pipes: Simulation: `method`
- Related: Euler integration, Runge-Kutta integration
- Id: `integration-method`

### Euler integration

Advancing each stock by its net flow at the start of the step times DT. Simple and fast, but needs a small DT.

- Also called: Euler's method
- In Pipes: Simulation: `method euler`
- Related: Runge-Kutta integration, Time step
- Id: `euler`

### Runge-Kutta integration

Advancing stocks with a weighted average of net flows sampled four times within the step (RK4). Far more accurate than Euler at the same DT.

- Also called: RK4, fourth-order Runge-Kutta
- In Pipes: Simulation: `method rk4`
- Related: Euler integration, Time step
- Id: `runge-kutta`

### Unit consistency

Every equation must balance its units, and a flow's unit must be its stock's unit per unit of time. Pipes refuses a model whose units do not balance.

- Also called: dimensional consistency, units check
- In Pipes: Validation: `unit_mismatch`
- Related: Equation, Flow
- Id: `unit-consistency`

### Simulation run

One computation of a model with one set of constants, a time horizon, a step and a method. Pipes runs are seeded and repeat exactly.

- Also called: run
- In Pipes: Simulation: `SimulationResult`
- Related: Simulation, Behaviour-over-time graph
- Id: `run`

### Time horizon

How far ahead a run goes. Long enough to see the delays play out and the policy's side effects arrive.

- Also called: horizon, simulation length
- In Pipes: Simulation: `time.start and time.stop`
- Related: Simulation run
- Id: `time-horizon`

### Test input

A deliberate change, such as a step, pulse or ramp, used to see how a model responds.

- Also called: step input, pulse input, ramp input
- In Pipes: Simulation: `step, pulse and ramp functions`
- Related: Equilibrium
- Id: `test-input`

### Noise

Random variation added to an input to test how a model behaves under disturbance. Pipes draws it from the run's seed so runs repeat.

- Also called: random disturbance
- In Pipes: Simulation: `random()`
- Related: Sensitivity analysis
- Id: `noise`

## Validation

How confidence in a model is built.

### Validation

Building confidence that a model is useful for its purpose. No model is valid in general; it is tested until it earns enough trust for the question.

- Also called: confidence building, model testing
- In Pipes: Validation: `validate`
- Related: Structure tests, Behaviour tests
- Id: `validation`

### Structure tests

Checks that the model's parts and equations correspond to how the real system works, including its units and boundary.

- Also called: structure verification, structure assessment
- In Pipes: Validation: `validate`
- Related: Unit consistency, Model boundary chart
- Id: `structure-tests`

### Behaviour tests

Checks that the model reproduces the reference mode and responds plausibly to tests.

- Also called: behavior reproduction
- In Pipes: Analysis: `classifyBehaviour`
- Related: Reference mode, Behaviour mode
- Id: `behaviour-tests`

### Extreme condition test

Driving inputs to extreme values, such as zero or very large, to check the model still behaves physically: stocks that cannot go negative do not.

- Also called: extreme conditions
- In Pipes: Validation: `extremeConditions`
- Related: Structure tests, Sensitivity analysis
- Id: `extreme-condition-test`

### Sensitivity analysis

Varying uncertain constants to see whether the conclusions change. A policy that works only for one value is fragile.

- Also called: parameter sensitivity
- In Pipes: Validation: `sensitivity`
- Related: Constant, Policy
- Id: `sensitivity-analysis`

### Dimensional analysis

Checking that every equation's units balance without fudge factors.

- In Pipes: Validation: `unit_mismatch`
- Related: Unit consistency
- Id: `dimensional-analysis`

### Integration error test

Halving the time step or changing the method to check the results do not depend on how they were computed.

- Also called: DT test
- In Pipes: Validation: `Euler converges toward RK4`
- Related: Time step, Integration method
- Id: `integration-error-test`

## System archetypes

Recurring structures with a known story.

### System archetype

A small feedback structure that recurs in many settings with a known story and a known trap.

- Also called: archetype, generic structure
- In Pipes: Template: `ARCHETYPES`
- Related: Fixes that fail, Limits to growth
- Id: `system-archetype`

### Fixes that fail

A fix relieves a problem quickly, but its side effects slowly feed the problem back, so it returns and calls for more of the same fix.

- In Pipes: Template: `fixes-that-fail`
- Related: Unintended consequences, Shifting the burden
- Id: `fixes-that-fail`

### Shifting the burden

A quick symptomatic fix takes pressure off a fundamental solution and wears down the ability to apply it, so dependence on the quick fix grows.

- Also called: addiction
- In Pipes: Template: `shifting-the-burden`
- Related: Fixes that fail
- Id: `shifting-the-burden`

### Limits to growth

A reinforcing loop of growth runs into a balancing loop as it approaches a limit, so growth slows and stops.

- Also called: limits to success
- In Pipes: Template: `limits-to-growth`
- Related: S-shaped growth, Carrying capacity
- Id: `limits-to-growth`

### Success to the successful

Two activities compete for one resource, and whichever does a little better gets more of it, so the gap between them widens.

- In Pipes: Template: `success-to-the-successful`
- Related: Reinforcing loop
- Id: `success-to-the-successful`

### Tragedy of the commons

Each user of a shared resource gains by using more, and the resource's decline is shared, so together they deplete it.

- Also called: commons
- In Pipes: Template: `tragedy-of-the-commons`
- Related: Overshoot and collapse
- Id: `tragedy-of-the-commons`

### Escalation

Two parties each respond to the other's position by outdoing it, so both build up without end.

- Also called: arms race
- In Pipes: Template: `escalation`
- Related: Reinforcing loop
- Id: `escalation`

### Eroding goals

When a gap persists, the goal is lowered instead of the performance raised, so standards drift down.

- Also called: drifting goals
- In Pipes: Template: `eroding-goals`
- Related: Goal, Gap
- Id: `eroding-goals`

### Growth and underinvestment

Growth nears a capacity limit that investment could lift, but investment waits for the shortfall to be obvious, so performance falls and demand with it.

- In Pipes: Template: `growth-and-underinvestment`
- Related: Limits to growth, Eroding goals
- Id: `growth-and-underinvestment`

### Accidental adversaries

Two partners who should help each other each take local actions that, by accident, hold the other back, so the partnership weakens.

- In Pipes: Template: `accidental-adversaries`
- Related: Escalation, Success to the successful
- Id: `accidental-adversaries`

## Composition

How systems nest inside systems in Pipes.

### System node (Pipes)

A node that stands for a whole system. It can be opened into its own graph, and it meets the outside only through its ports.

- Also called: subsystem node, module
- In Pipes: Node: `system`
- Related: Port, Sector
- Id: `system-node`

### Port (Pipes)

A typed opening in a system node: an inflow or outflow port carries material to or from a stock inside it, and an information port carries a value in or out.

- Also called: interface
- In Pipes: Node: `system.ports`
- Related: System node, Material link, Information link
- Id: `port`

### Flattening (Pipes)

Replacing each system node by its inner graph, joined through its ports, so the whole can be checked and simulated as one model.

- In Pipes: Analysis: `flatten`
- Related: System node, Port
- Id: `flattening`

## Agents

Agents as decision rules inside a system.

### Agent node (Pipes)

A decision rule played by an agent. It reads only its information links and sets one or more flows or auxiliaries. In a simulation it is a fixed formula; in a run it can hand the same inputs to a real agent.

- Also called: agent, decision maker
- In Pipes: Node: `agent`
- Related: Decision rule, Bounded rationality
- Id: `agent-node`

### Agent binding (Pipes)

The link from an agent node to the Pipes workflow whose runs play its part outside simulation.

- In Pipes: Node: `agent.binding`
- Related: Agent node
- Id: `agent-binding`
