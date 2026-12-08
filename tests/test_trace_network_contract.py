"""Keep the trace analyzer synthetic regressions in the ordinary QA gate."""
import contextlib
import copy
import json
import tempfile
from pathlib import Path
import io
import unittest

from scripts.analyze_first_paint_gap import self_test, main, analyze, select_anchors


class TraceNetworkContract(unittest.TestCase):
    def test_trace_self_test(self):
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            result = self_test()
        self.assertEqual(result, 0, output.getvalue())



class StrictTraceContract(unittest.TestCase):
    def setUp(self):
        url = 'https://example.test/'
        def marker(name, ts, data, pid=1, tid=1, frame='root'):
            return dict(name=name, ts=ts, pid=pid, tid=tid, ph='R', args={'frame':frame,'data':data})
        self.events = [
            dict(name='TracingStartedInBrowser',args={'data':{'frames':[{'frame':'root','isOutermostMainFrame':True}]}}),
            dict(name='thread_name',ph='M',pid=1,tid=1,args={'name':'CrRendererMain'}),
            dict(name='thread_name',ph='M',pid=2,tid=2,args={'name':'CrRendererMain'}),
            marker('navigationStart',500000,{},pid=2,tid=2,frame='foreign'),
            marker('firstPaint',600000,{},pid=2,tid=2,frame='foreign'),
            marker('navigationStart',1000000,{'documentLoaderURL':url,'isOutermostMainFrame':True,'isLoadingMainFrame':True,'navigationId':'nav'}),
            marker('firstContentfulPaint',1500000,{'navigationId':'nav'}),
            marker('largestContentfulPaint::Candidate',1600000,{'navigationId':'nav','isOutermostMainFrame':True}),
            dict(name='RunTask',ph='X',ts=1300000,dur=100000,pid=1,tid=1),
            dict(name='RunTask',ph='X',ts=600000,dur=500000,pid=2,tid=2),
            dict(name='RunTask',ph='X',ts=1200000,dur=500000,pid=2,tid=2),
        ]
        self.report=dict(lighthouseVersion='12.6.1',gatherMode='navigation',finalDisplayedUrl=url,mainDocumentUrl=url,finalUrl=url,audits={'metrics':{'details':{'items':[
            dict(observedNavigationStartTs=1000000,observedTimeOriginTs=1000000,observedFirstContentfulPaintTs=1500000,observedLargestContentfulPaintTs=1600000,observedTraceEndTs=2000000,observedNavigationStart=0,observedFirstContentfulPaint=500,observedLargestContentfulPaint=600),
            dict(lcpInvalidated=False)]}}})

    def test_selected_anchors_override_heuristics(self):
        anchors=select_anchors(self.events,self.report)
        result=analyze(self.events,anchors=anchors)
        self.assertEqual(anchors['thread'],(1,1))
        self.assertEqual(result['window']['first_paint_ms'],500)
        self.assertEqual(result['main_thread_work_ms'],100)

    def test_wrong_report_and_early_lcp_rejected(self):
        for key in ('observedNavigationStartTs','observedFirstContentfulPaintTs','observedLargestContentfulPaintTs'):
            report=copy.deepcopy(self.report)
            report['audits']['metrics']['details']['items'][0][key]+=1
            with self.assertRaises(ValueError): select_anchors(self.events,report)

    def test_cli_identity_and_fail_closed(self):
        with tempfile.TemporaryDirectory() as tmp:
            d=Path(tmp);out=d/'strict.json'
            (d/'report-0.trace.json').write_text(json.dumps({'traceEvents':self.events}),encoding='utf-8')
            (d/'report.json').write_text(json.dumps(self.report),encoding='utf-8')
            (d/'aaa.json').write_text('{}',encoding='utf-8')
            with contextlib.redirect_stdout(io.StringIO()),contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(main([str(d),'--strict-lhr','--out',str(out)]),0)
                data=json.loads(out.read_text())
                self.assertEqual(data['measurement_identity'],'verified_anchors')
                self.assertEqual(data['analysis_window_end'],'FCP')
                self.assertEqual(data['marker_vs_lhr_ms'],0)
                self.assertFalse(data['causal_lcp_attribution'])
                with self.assertRaises(SystemExit) as exc: main([str(d),'--strict-lhr','--fcp-ms','500'])
                self.assertEqual(exc.exception.code,2)
                self.report['lighthouseVersion']='unknown'
                (d/'report.json').write_text(json.dumps(self.report),encoding='utf-8')
                self.assertEqual(main([str(d),'--strict-lhr','--out',str(d/'rejected.json')]),2)
                self.assertFalse((d/'rejected.json').exists())
                self.assertEqual(main([str(d),'--out',str(d/'legacy.json')]),0)
                self.assertEqual(json.loads((d/'legacy.json').read_text())['measurement_identity'],'legacy_unverified')


if __name__ == "__main__":
    unittest.main()
