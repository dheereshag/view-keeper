/* first script of the 'frames' registration, which runs in every frame of every site
   so that third-party iframes of enabled websites are covered; guard.js leaves the top
   document alone and main.js stays inactive until isolated.js confirms the top site */
globalThis[Symbol.for('__lwys_ctv_frame__')] = true;
