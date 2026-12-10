"""CPU NumPy training. Receives temporary feature tables; emits only SOP models."""
import argparse, csv, json, math, pathlib, time
import numpy as np

def quote(value):
    return json.dumps(value, ensure_ascii=False)

def matrix(path):
    data=np.loadtxt(path,delimiter='\t',dtype=np.float64,ndmin=2)
    return data[:,1:],data[:,0:1]

def fit(X,y,V,v,hidden,seed,epochs=80):
    rng=np.random.default_rng(seed)
    if hidden:
        W=rng.normal(0,.17,(X.shape[1],hidden));b=np.zeros((1,hidden));U=rng.normal(0,.17,(hidden,1));c=np.zeros((1,1))
        params=[W,b,U,c]
    else:
        W=np.zeros((X.shape[1],1));b=np.zeros((1,1));params=[W,b]
    ms=[np.zeros_like(p) for p in params];vs=[np.zeros_like(p) for p in params]
    pos=max(1,int(y.sum()));neg=max(1,len(y)-pos);sample_weight=np.where(y==1,len(y)/(2*pos),len(y)/(2*neg))
    step=0;best=float('inf');best_state=None;best_epoch=0
    def forward(x):
        if hidden:
            h=np.tanh(x@W+b);z=h@U+c
        else:
            h=x;z=x@W+b
        p=1/(1+np.exp(-np.clip(z,-35,35)))
        return h,p
    for epoch in range(epochs):
        order=rng.permutation(len(X))
        for begin in range(0,len(X),256):
            ids=order[begin:begin+256];x=X[ids];target=y[ids];h,p=forward(x);dz=(p-target)*sample_weight[ids]/len(ids)
            if hidden:
                du=h.T@dz+1e-5*U;dc=dz.sum(axis=0,keepdims=True);dh=(dz@U.T)*(1-h*h);dw=x.T@dh+1e-5*W;db=dh.sum(axis=0,keepdims=True);grads=[dw,db,du,dc]
            else:grads=[x.T@dz+1e-5*W,dz.sum(axis=0,keepdims=True)]
            step+=1
            for k,(p0,g) in enumerate(zip(params,grads)):
                np.clip(g,-5,5,out=g);ms[k]=.9*ms[k]+.1*g;vs[k]=.999*vs[k]+.001*g*g
                p0-=.004*(ms[k]/(1-.9**step))/(np.sqrt(vs[k]/(1-.999**step))+1e-8)
        _,prediction=forward(V)
        # Validation loss is balanced with TRAIN class weights; test is never loaded.
        vw=np.where(v==1,len(y)/(2*pos),len(y)/(2*neg))
        loss=float(np.mean(vw*(-v*np.log(np.maximum(prediction,1e-12))-(1-v)*np.log(np.maximum(1-prediction,1e-12)))))
        if loss<best:
            best=loss;best_epoch=epoch+1;best_state=[p.copy() for p in params]
    return best_state,best,best_epoch

def emit(path,name,state,hidden,seed,epoch,train_groups,val_groups,digest,loss,feature_version):
    width=state[0].shape[0]
    header=f'@model intuition.model name={quote(name)} format=1 featureVersion={quote(feature_version)} inputs={width} hidden={hidden} activation={quote("tanh" if hidden else "linear")} seed={seed} epoch={epoch} trainingGroups={train_groups} validationGroups={val_groups} trainingDigest={quote(digest)} validationLoss={loss:.17g}\n'
    rows=[header]
    def row(name,layer,index,weights,bias):
        return f'@{name} intuition.weight model=$model layer={quote(layer)} row={index}'+''.join(f' values={float(w):.17g}' for w in weights)+f' bias={float(bias):.17g}\n'
    if hidden:
        W,b,U,c=state
        for j in range(hidden):rows.append(row('hidden_'+str(j),'hidden',j,W[:,j],b[0,j]))
        rows.append(row('output','output',0,U[:,0],c[0,0]))
    else:
        W,b=state;rows.append(row('output','output',0,W[:,0],b[0,0]))
    pathlib.Path(path).write_text(''.join(rows),encoding='utf-8')

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--train',required=True);parser.add_argument('--validation',required=True);parser.add_argument('--output',required=True);parser.add_argument('--version',default='v1');parser.add_argument('--feature-version',default='sop-relevance-features-v1');parser.add_argument('--digest',required=True);parser.add_argument('--train-groups',type=int,required=True);parser.add_argument('--validation-groups',type=int,required=True);args=parser.parse_args()
    X,y=matrix(args.train);V,v=matrix(args.validation);start=time.perf_counter();folder=pathlib.Path(args.output);folder.mkdir(parents=True,exist_ok=True)
    for name,hidden in [('intuition-relevance-'+args.version,24),('intuition-linear-'+args.version,0)]:
        state,loss,epoch=fit(X,y,V,v,hidden,seed=7319)
        emit(folder/(name+'.sop'),name,state,hidden,7319,epoch,args.train_groups,args.validation_groups,args.digest,loss,args.feature_version)
        print(f'{name}: epoch={epoch}; validationLoss={loss:.6f}; trainingRows={len(X)}; validationRows={len(V)}')
    print(f'CPU training seconds={time.perf_counter()-start:.6f}')
