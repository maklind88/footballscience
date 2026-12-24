import { isReviewableSnapshot } from './snapshot-history-format.mjs';
import { isArchived, isArchiveBlock, decodeArchived } from './browser-archive-codec.mjs';

// Read only: never create/upgrade a database, repair a row, or prune history.
export async function readSnapshotHistory({ indexedDB, databaseName, storeName = 'snapshots', scope, allowedKeys,
  id, beforeKey, maxRows = 100, maxBytes = 20 * 1024 * 1024, timeoutMs = 3000, signal }) {
  const empty = status => ({ status, rows:[], skipped:0, inspected:0, nextKey:null });
  if (!scope || signal?.aborted || !indexedDB?.databases || !(allowedKeys instanceof Set)) return empty('unavailable');
  let enumerationTimer;
  try {
    const databases = await Promise.race([indexedDB.databases(),new Promise((_,reject)=>{
      enumerationTimer=setTimeout(()=>reject(new Error('Storage unavailable')),timeoutMs);
    })]);
    if (!Array.isArray(databases)) return empty('unavailable');
    if (!databases.some(database=>database.name===databaseName)) return empty('absent');
  } catch { return empty('unavailable'); }
  finally { clearTimeout(enumerationTimer); }
  return new Promise(resolve=>{
    const report=empty('complete'), page=[];
    let database,transaction,finished=false,bytes=0;
    const cancel=()=>finish('unavailable');
    const finish=status=>{
      if(finished)return;finished=true;clearTimeout(timer);
      signal?.removeEventListener('abort',cancel);
      if(status!=='complete') { try{transaction?.abort();}catch{} }
      database?.close();report.status=status;
      // An aborted/denied read must not look like a complete empty history.
      if(status==='unavailable')report.rows=[];
      resolve(report);
    };
    const timer=setTimeout(()=>finish('partial'),timeoutMs);
    if(signal?.aborted){cancel();return;}
    signal?.addEventListener('abort',cancel,{once:true});

    // Async decompression would let the cursor transaction expire. Buffer only
    // one bounded page and advance its continuation after each verified read.
    async function reviewPage() {
      for(const item of page) {
        if(finished)return;
        let {row}=item;
        if(item.archived && row.scope===scope) {
          try { row=await decodeArchived(database,row,storeName); }
          catch {
            if(finished)return;
            if(id!==undefined){finish('unavailable');return;}
            report.status='partial';
            row=null;
          }
          if(finished)return;
        } else if(item.archived) row=null;
        if(!item.oversized)report.inspected++;
        if(isReviewableSnapshot(row,scope,allowedKeys))report.rows.push(row);
        else report.skipped++;
        if(id===undefined)report.nextKey=item.key;
      }
      finish(report.status);
    }
    try {
      const request=indexedDB.open(databaseName);
      request.onupgradeneeded=()=>request.transaction.abort();
      request.onerror=request.onblocked=()=>finish('unavailable');
      request.onsuccess=()=>{
        database=request.result;
        if(finished){database.close();return;}
        database.onversionchange=()=>finish('partial');
        if(!database.objectStoreNames.contains(storeName)){finish('unavailable');return;}
        try {
          transaction=database.transaction(storeName,'readonly');
          transaction.oncomplete=()=>reviewPage().catch(()=>finish('unavailable'));
          transaction.onerror=transaction.onabort=()=>finish('unavailable');
          const store=transaction.objectStore(storeName);
          if(store.keyPath!=='id'){finish('unavailable');return;}
          const read=id===undefined?store.openCursor(beforeKey === undefined ? null : IDBKeyRange.upperBound(beforeKey,true),'prev'):store.get(id);
          read.onerror=()=>finish('unavailable');
          read.onsuccess=()=>{
            if(finished)return;
            const cursor=id===undefined?read.result:null,row=cursor?.value ?? (id===undefined?undefined:read.result);
            if(row===undefined)return;
            try {
              if(isArchiveBlock(row)){cursor?.continue();return;}
              if(page.length>=maxRows){report.status='partial';return;}
              const archived=isArchived(row);
              const size=archived ? (Number.isSafeInteger(row.rawBytes)&&row.rawBytes>0 ? row.rawBytes*2 : Infinity)
                : JSON.stringify(row).length*2;
              if(size>maxBytes){
                if(cursor)page.push({key:cursor.key,oversized:true});
                report.status='partial';return;
              }
              if(bytes+size>maxBytes){report.status='partial';return;}
              bytes+=size;
              page.push({key:cursor?.key,row,archived});
              cursor?.continue();
            } catch {finish('unavailable');}
          };
        } catch {finish('unavailable');}
      };
    } catch {finish('unavailable');}
  });
}
