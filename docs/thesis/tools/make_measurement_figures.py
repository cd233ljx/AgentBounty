"""Plot actual archived M4 measurements; absent groups are never fabricated."""
from pathlib import Path
import sys, json, math
from datetime import datetime
ROOT=Path(__file__).resolve().parents[3]
sys.path.insert(0,str(ROOT/'.cache/thesis/python'))
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib import font_manager
import numpy as np
BASE=ROOT/'docs/thesis'; OUT=BASE/'figures'
data=json.loads((BASE/'prototype-experiment-data.json').read_text())
font_manager.fontManager.addfont('/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc')
plt.rcParams.update({'font.family':'Noto Sans CJK JP','font.size':11.5,'axes.unicode_minus':False,'savefig.facecolor':'white'})
colors=['#36596d','#7d938b','#af9570','#6e7084']
catalog=[]

def polish(ax):
    ax.spines[['top','right']].set_visible(False); ax.grid(axis='y',color='#dde2e5',linewidth=.6);ax.set_axisbelow(True)
def save(fig,name,description,source):
    fig.savefig(OUT/name,dpi=300,bbox_inches='tight',pad_inches=.16);plt.close(fig)
    catalog.append({'file':name,'description':description,'source':source})
def seconds(a,b): return (datetime.fromisoformat(b.replace('Z','+00:00'))-datetime.fromisoformat(a.replace('Z','+00:00'))).total_seconds()

runs={run['runId']:run for run in data['runs']}
groups={group['name']:group for group in data['repeatGroups']}
labels=[('scripted-all','scripted'),('live-dedupe','live：稳定去重'),('live-merge','live：区间合并')]
if all(groups[key]['finishedN']==groups[key]['plannedN'] for key,_ in labels):
    fig,axes=plt.subplots(2,1,figsize=(8.3,7.1),sharex=True)
    for panel, metric in zip(axes,['elapsedWallSeconds','commandElapsedWallSeconds']):
        for index,(key,label) in enumerate(labels):
            group=groups[key]; selected=[runs[id] for id in group['runIds'] if runs[id].get(metric) is not None]
            values=[run[metric] for run in selected]; jitter=np.linspace(-.13,.13,len(values))
            for offset,run,value in zip(jitter,selected,values):
                success=run['status']=='PASS' and run['reportVerdict']=='pass'
                panel.scatter(index+offset,value,s=40 if success else 65,color=colors[index] if success else '#b34747',marker='o' if success else 'x',alpha=.88)
            stats=group['allFinishedWallSeconds' if metric=='elapsedWallSeconds' else 'commandWallSeconds']
            panel.plot([index-.22,index+.22],[stats['median']]*2,color=colors[index],lw=2.7)
            panel.scatter(index,stats['p95NearestRank'],marker='D',s=65,color=colors[index],edgecolor='white',zorder=4)
            panel.text(index,max(values)+2,f"完成结算{group['successN']} / 结束记录{group['finishedN']}",ha='center',fontsize=10)
        panel.set_ylim(bottom=0);polish(panel)
    axes[0].set_ylabel('运行区间耗时 / 秒');axes[1].set_ylabel('外层命令总耗时 / 秒')
    axes[1].set_xticks(range(3),[f"{label}（n={groups[key]['finishedN']}）" for key,label in labels])
    fig.text(.5,.015,'圆点为成功，红叉为失败；横线为中位数，菱形为包含失败的最近秩P95；n=10时P95为最大值',ha='center',fontsize=9.8)
    fig.tight_layout(rect=(0,.05,1,.98))
    save(fig,'fig6-8-repeats.png','30次独立重复任务的运行区间与外层命令总耗时','docs/thesis/prototype-experiment-data.json；scripted-repetitions与live-repetitions')

recovery=data['observations'].get('recovery')
if recovery and recovery['data']['status']=='PASS':
    cases=recovery['data']['cases']; fig,ax=plt.subplots(figsize=(8.3,4.7))
    names={'create':'创建','set-budget':'设定预算','approve':'授权','fund':'资助','submit':'提交','complete':'完成结算'}
    values=[seconds(case['resumedAt'],case['finishedAt']) for case in cases]
    bars=ax.bar([names[case['point']] for case in cases],values,color=colors[0],width=.58)
    for bar,case,value in zip(bars,cases,values):ax.text(bar.get_x()+bar.get_width()/2,value+.3,f"job{case['jobId']}\n{value:.2f}s",ha='center',fontsize=10.5)
    ax.set_ylim(0,max(values)*1.24);ax.set_ylabel('重启请求至完整核验 / 秒');polish(ax)
    ax.text(.5,-.18,'六处均真实SIGKILL后重启：原hash/nonce不变；每任务6笔唯一交易；资金90 / 5 / 5',transform=ax.transAxes,ha='center',fontsize=10)
    save(fig,'fig6-9-recovery.png','六个真实中断点的恢复耗时及资金检查结果',recovery['sourcePath'])

pressure=data['observations'].get('pressure')
if pressure and pressure['data']['passed']:
    tests=pressure['data']['tests'];fig,ax=plt.subplots(figsize=(8.3,4.4))
    names={'ram-exhaustion':'内存耗尽\n512 MiB','pids-pressure':'进程压力\n64 pids','tmpfs-pressure':'临时目录压力\n32 MiB'}
    values=[test['case']['durationMs'] for test in tests];bars=ax.bar([names[test['test']] for test in tests],values,color=colors[:3],width=.5)
    notes=['resource_limit\n退出137','EAGAIN\nerrno=11','ENOSPC\nerrno=28']
    for bar,value,note in zip(bars,values,notes):ax.text(bar.get_x()+bar.get_width()/2,value+45,f'{value} ms\n{note}',ha='center',fontsize=10.5)
    ax.set_ylim(0,max(values)*1.35);ax.set_ylabel('单次压力案例观测耗时 / ms');polish(ax)
    ax.text(.5,-.24,'每类一次边界探测，结果用于确认资源限制生效；不表示长期承载能力或容器逃逸测试',transform=ax.transAxes,ha='center',fontsize=10)
    save(fig,'fig6-10-pressure.png','内存、进程数与临时目录三类真实资源压力结果',pressure['sourcePath'])

performance=data['observations'].get('httpPerformance')
if performance and performance['data'].get('finishedAt'):
    rows=performance['data']['results'];paths=list(dict.fromkeys(row['path'] for row in rows));loads=sorted(set(row['concurrency'] for row in rows))
    names=['任务列表' if '/relay/jobs?' in path else '任务详情' if path.startswith('/relay/jobs/') else '独立证据' if path.startswith('/evidence/jobs/') else '运行详情' for path in paths]
    fig,axes=plt.subplots(2,1,figsize=(8.3,6.6),sharex=True);x=np.arange(len(paths));width=.34
    for ax,metric,title in zip(axes,['p95Ms','medianMs'],['最近秩P95 / ms','中位数 / ms']):
        for offset,load in enumerate(loads):
            selected=[next(row for row in rows if row['path']==path and row['concurrency']==load) for path in paths]
            values=[row[metric] if row[metric] is not None else np.nan for row in selected]
            bars=ax.bar(x+(offset-.5)*width,values,width=width,color=colors[offset],label=f'并发{load}')
            for bar,value,row in zip(bars,values,selected):
                if not math.isnan(value): ax.text(bar.get_x()+bar.get_width()/2,value+max(values)*.035,f'{value:.1f}',ha='center',fontsize=9.5)
        peak=max([row[metric] for row in rows if row[metric] is not None]+[0])
        ax.set_ylim(0,peak*1.35 if peak>0 else 1)
        ax.set_ylabel(title);polish(ax)
    axes[0].axhline(1000,color='#b34747',ls='--',lw=1,label='P95目标1000 ms')
    axes[0].legend(frameon=False,ncol=3);axes[1].set_xticks(x,names)
    counts='；'.join(f"并发{load}成功{sum(row['success'] for row in rows if row['concurrency']==load)}/{sum(row['requests'] for row in rows if row['concurrency']==load)}" for load in loads)
    fig.text(.5,.012,f'各路线各负载实际{performance["data"]["samplesPerRouteAndLoad"]}次；{counts}；仅统计本地只读HTTP响应',ha='center',fontsize=9.5)
    fig.tight_layout(rect=(0,.045,1,1))
    save(fig,'fig6-11-http.png','四类只读HTTP路由在两种并发下的实测响应耗时',performance['sourcePath'])

live_ids=set(groups['live-dedupe']['runIds']+groups['live-merge']['runIds'])
live_runs=sorted([runs[id] for id in live_ids if runs[id]['finishedAt']],key=lambda run:(run['templateId'],run['startedAt']))
if len(live_runs)==20:
    fig,axes=plt.subplots(2,1,figsize=(8.3,6.5),gridspec_kw={'height_ratios':[2,1]},sharex=True)
    x=np.arange(len(live_runs));inputs=[run['usage']['input_tokens']/1000 if run.get('usage') and run['usage']['input_tokens'] is not None else np.nan for run in live_runs];outputs=[run['usage']['output_tokens']/1000 if run.get('usage') and run['usage']['output_tokens'] is not None else np.nan for run in live_runs]
    axes[0].bar(x,inputs,width=.65,color=colors[0],label='输入Token');axes[0].bar(x,outputs,bottom=inputs,width=.65,color=colors[2],label='输出Token')
    
    for index,(input_value,output_value) in enumerate(zip(inputs,outputs)):
        if math.isnan(input_value) or math.isnan(output_value): axes[0].text(index,.2,'未报告',ha='center',va='bottom',rotation=90,color='#b34747',fontsize=9)
    axes[0].set_ylabel('CLI报告Token / 千');axes[0].legend(frameon=False,ncol=2);polish(axes[0])
    axes[1].bar(x,[run['controllerCliCalls'] for run in live_runs],width=.65,color=colors[1]);axes[1].set_ylabel('CLI生成次数');axes[1].set_ylim(0,max(run['controllerCliCalls'] for run in live_runs)+.5);polish(axes[1])
    axes[1].set_xticks(x,[f"{index%10+1}" for index in x]);axes[1].set_xlabel('各模板按实际开始时间排序的独立任务序号')
    for ax in axes: ax.axvline(9.5,color='#777',ls='--',lw=.8)
    axes[0].text(.25,1.04,'稳定去重：10次',transform=axes[0].transAxes,ha='center');axes[0].text(.75,1.04,'区间合并：10次',transform=axes[0].transAxes,ha='center')
    fig.text(.5,.015,'缺失Token不记为0；thinking_tokens不重复累加；实际返回模型和远端内部调用次数未确定',ha='center',fontsize=10)
    fig.tight_layout(rect=(0,.04,1,.98))
    save(fig,'fig6-12-generations.png','20次真实生成的CLI调用次数与输入输出Token','docs/thesis/prototype-experiment-data.json；live-repetitions')

(OUT/'measurement-figure-catalog.json').write_text(json.dumps(catalog,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({'generated':len(catalog),'figures':[entry['file'] for entry in catalog]},ensure_ascii=False))
