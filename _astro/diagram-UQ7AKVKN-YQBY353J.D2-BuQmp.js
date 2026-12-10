import{t as e}from"./chunk-VII2H2IX.kBFq0K7l.js";import{M as t}from"./chunk-KOCW2XDZ.CPLQkynD.js";import{p as n}from"./render-O7CIS3YK.11f3pM4D.js";import{i as r}from"./chunk-S2UQUSRU.BugJH8HL.js";import"./chunk-WGJ4HU3W._gJQQ_pI.js";import{E as i,J as a,Q as o,S as s,Y as c,b as l,k as u,l as d,m as f,o as p,x as m}from"./chunk-W7FHEGFS.DhL9InJN.js";import{t as h}from"./chunk-YJFJOXZG.Ctsd8L8d.js";import{n as g}from"./chunk-AMVFOWMQ.Cgmb5DU3.js";import{m as _}from"./docs-mermaid.Bs-PfV-3.js";var v={showLegend:!0,ticks:5,max:null,min:0,graticule:`circle`},y=32,b={axes:[],curves:[],options:v},x=structuredClone(b),S=f.radar,C=g(()=>r({...S,...s().radar}),`getConfig`),w=g(()=>x.axes,`getAxes`),T=g(()=>x.curves,`getCurves`),E=g(()=>x.options,`getOptions`),D=g(e=>{x.axes=e.map(e=>({name:e.name,label:e.label??e.name}))},`setAxes`),O=g(e=>{x.curves=e.map(e=>({name:e.name,label:e.label??e.name,entries:k(e.entries)}))},`setCurves`),k=g(e=>{if(e[0].axis==null)return e.map(e=>e.value);let t=w();if(t.length===0)throw Error(`Axes must be populated before curves for reference entries`);return t.map(t=>{let n=e.find(e=>e.axis?.$refText===t.name);if(n===void 0)throw Error(`Missing entry for axis `+t.label);return n.value})},`computeCurveEntries`),A={getAxes:w,getCurves:T,getOptions:E,setAxes:D,setCurves:O,setOptions:g(e=>{let t=e.reduce((e,t)=>(e[t.name]=t,e),{});x.options={showLegend:t.showLegend?.value??v.showLegend,ticks:t.ticks?.value??v.ticks,max:t.max?.value??v.max,min:t.min?.value??v.min,graticule:t.graticule?.value??v.graticule},x.options.ticks>y&&(h.warn(`Radar diagram ticks (${x.options.ticks}) exceeds maximum allowed (${y}). Using ${y} instead.`),x.options.ticks=y)},`setOptions`),getConfig:C,clear:g(()=>{p(),x=structuredClone(b)},`clear`),setAccTitle:c,getAccTitle:m,setDiagramTitle:o,getDiagramTitle:i,getAccDescription:l,setAccDescription:a},j=g(t=>{e(t,A);let{axes:n,curves:r,options:i}=t;A.setAxes(n),A.setCurves(r),A.setOptions(i)},`populate`),M={parse:g(async e=>{let n=await t(`radar`,e);h.debug(n),j(n)},`parse`)},N=g((e,t,r,i)=>{let a=i.db,o=a.getAxes(),s=a.getCurves(),c=a.getOptions(),l=a.getConfig(),u=a.getDiagramTitle(),d=P(n(t),l),f=c.max??Math.max(...s.map(e=>Math.max(...e.entries))),p=c.min,m=Math.min(l.width,l.height)/2;F(d,o,m,c.ticks,c.graticule),I(d,o,m,l),L(d,o,s,p,f,c.graticule,l),B(d,s,c.showLegend,l),d.append(`text`).attr(`class`,`radarTitle`).text(u).attr(`x`,0).attr(`y`,-l.height/2-l.marginTop)},`draw`),P=g((e,t)=>{let n=t.width+t.marginLeft+t.marginRight,r=t.height+t.marginTop+t.marginBottom,i={x:t.marginLeft+t.width/2,y:t.marginTop+t.height/2};return d(e,r,n,t.useMaxWidth??!0),e.attr(`viewBox`,`0 0 ${n} ${r}`).attr(`overflow`,`visible`),e.append(`g`).attr(`transform`,`translate(${i.x}, ${i.y})`)},`drawFrame`),F=g((e,t,n,r,i)=>{if(i===`circle`)for(let t=0;t<r;t++){let i=n*(t+1)/r;e.append(`circle`).attr(`r`,i).attr(`class`,`radarGraticule`)}else if(i===`polygon`){let i=t.length;for(let a=0;a<r;a++){let o=n*(a+1)/r,s=t.map((e,t)=>{let n=2*t*Math.PI/i-Math.PI/2;return`${o*Math.cos(n)},${o*Math.sin(n)}`}).join(` `);e.append(`polygon`).attr(`points`,s).attr(`class`,`radarGraticule`)}}},`drawGraticule`),I=g((e,t,n,r)=>{let i=t.length;for(let a=0;a<i;a++){let o=t[a].label,s=2*a*Math.PI/i-Math.PI/2,c=Math.cos(s),l=Math.sin(s);e.append(`line`).attr(`x1`,0).attr(`y1`,0).attr(`x2`,n*r.axisScaleFactor*c).attr(`y2`,n*r.axisScaleFactor*l).attr(`class`,`radarAxisLine`);let u=c>.01?`start`:c<-.01?`end`:`middle`,d=l>.01?`hanging`:l<-.01?`auto`:`central`;e.append(`text`).text(o).attr(`x`,n*r.axisLabelFactor*c+4*c).attr(`y`,n*r.axisLabelFactor*l+4*l).attr(`text-anchor`,u).attr(`dominant-baseline`,d).attr(`class`,`radarAxisLabel`)}},`drawAxes`);function L(e,t,n,r,i,a,o){let s=t.length,c=Math.min(o.width,o.height)/2;n.forEach((t,n)=>{if(t.entries.length!==s)return;let l=t.entries.map((e,t)=>{let n=2*Math.PI*t/s-Math.PI/2,a=R(e,r,i,c);return{x:a*Math.cos(n),y:a*Math.sin(n)}});a===`circle`?e.append(`path`).attr(`d`,z(l,o.curveTension)).attr(`class`,`radarCurve-${n}`):a===`polygon`&&e.append(`polygon`).attr(`points`,l.map(e=>`${e.x},${e.y}`).join(` `)).attr(`class`,`radarCurve-${n}`)})}_(L,`drawCurves`),g(L,`drawCurves`);function R(e,t,n,r){return r*(Math.min(Math.max(e,t),n)-t)/(n-t)}_(R,`relativeRadius`),g(R,`relativeRadius`);function z(e,t){let n=e.length,r=`M${e[0].x},${e[0].y}`;for(let i=0;i<n;i++){let a=e[(i-1+n)%n],o=e[i],s=e[(i+1)%n],c=e[(i+2)%n],l={x:o.x+(s.x-a.x)*t,y:o.y+(s.y-a.y)*t},u={x:s.x-(c.x-o.x)*t,y:s.y-(c.y-o.y)*t};r+=` C${l.x},${l.y} ${u.x},${u.y} ${s.x},${s.y}`}return`${r} Z`}_(z,`closedRoundCurve`),g(z,`closedRoundCurve`);function B(e,t,n,r){if(!n)return;let i=(r.width/2+r.marginRight)*3/4,a=-(r.height/2+r.marginTop)*3/4;t.forEach((t,n)=>{let r=e.append(`g`).attr(`transform`,`translate(${i}, ${a+n*20})`);r.append(`rect`).attr(`width`,12).attr(`height`,12).attr(`class`,`radarLegendBox-${n}`),r.append(`text`).attr(`x`,16).attr(`y`,0).attr(`class`,`radarLegendText`).text(t.label)})}_(B,`drawLegend`),g(B,`drawLegend`);var V={draw:N},H=g((e,t)=>{let n=``;for(let r=0;r<e.THEME_COLOR_LIMIT;r++){let i=e[`cScale${r}`];n+=`
		.radarCurve-${r} {
			color: ${i};
			fill: ${i};
			fill-opacity: ${t.curveOpacity};
			stroke: ${i};
			stroke-width: ${t.curveStrokeWidth};
		}
		.radarLegendBox-${r} {
			fill: ${i};
			fill-opacity: ${t.curveOpacity};
			stroke: ${i};
		}
		`}return n},`genIndexStyles`),U=g(e=>{let t=u(),n=s(),i=r(t,n.themeVariables);return{themeVariables:i,radarOptions:r(i.radar,e)}},`buildRadarStyleOptions`),W={parser:M,db:A,renderer:V,styles:g(({radar:e}={})=>{let{themeVariables:t,radarOptions:n}=U(e);return`
	.radarTitle {
		font-size: ${t.fontSize};
		color: ${t.titleColor};
		dominant-baseline: hanging;
		text-anchor: middle;
	}
	.radarAxisLine {
		stroke: ${n.axisColor};
		stroke-width: ${n.axisStrokeWidth};
	}
	.radarAxisLabel {
		font-size: ${n.axisLabelFontSize}px;
		color: ${n.axisColor};
	}
	.radarGraticule {
		fill: ${n.graticuleColor};
		fill-opacity: ${n.graticuleOpacity};
		stroke: ${n.graticuleColor};
		stroke-width: ${n.graticuleStrokeWidth};
	}
	.radarLegendText {
		text-anchor: start;
		font-size: ${n.legendFontSize}px;
		dominant-baseline: hanging;
	}
	${H(t,n)}
	`},`styles`)};export{W as diagram};